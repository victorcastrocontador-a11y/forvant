import { Injectable, Logger } from '@nestjs/common';
import { Channel, Prisma, Ticket } from '@prisma/client';
import { holidayOn, isWithinBusinessHours } from '../../common/calendar';
import { sha256 } from '../../common/crypto';
import { ACTIVE_STATUSES, BotFlow, DEFAULT_BOT_MENU } from '../../common/defaults';
import { AppError } from '../../common/errors';
import { render } from '../../common/template';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { QueuesService } from '../../infra/queues.service';
import { RealtimeService } from '../../infra/realtime.service';
import { StorageService } from '../../infra/storage.service';
import { config } from '../../config';
import { InboundMessageEvent, ProviderError } from '../channels/provider';
import { ProvidersService } from '../channels/providers.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrgService } from '../org/org.service';
import { MessagingService, previewOf } from './messaging.service';
import { RoutingService } from './routing.service';
import { SlaService } from './sla.service';
import { TicketStateService } from './ticket-state.service';
import { TicketsService } from './tickets.service';

interface BotState {
  step: 'menu' | 'company' | 'survey' | 'survey_comment';
  ticketId: string;
  attempts?: number;
  companyIds?: string[];
  at?: number;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

@Injectable()
export class InboundService {
  private readonly log = new Logger('Entrada');

  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: ProvidersService,
    private readonly queues: QueuesService,
    private readonly org: OrgService,
    private readonly tickets: TicketsService,
    private readonly messaging: MessagingService,
    private readonly routing: RoutingService,
    private readonly state: TicketStateService,
    private readonly sla: SlaService,
    private readonly storage: StorageService,
    private readonly rt: RealtimeService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- webhook (api)

  /** Valida, grava o evento bruto de forma idempotente e enfileira. Nada de trabalho pesado aqui. */
  async receive(channelKey: string, rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>, payload: unknown) {
    const channel = await this.prisma.channel.findUnique({ where: { webhookKey: channelKey } });
    if (!channel || channel.status === 'disabled') throw new AppError(404, 'Canal não encontrado.');
    const provider = this.providers.for(channel);
    const body = rawBody ?? Buffer.from(JSON.stringify(payload ?? {}));
    if (!provider.verifySignature(channel, body, headers)) {
      await this.audit.log({ organizationId: channel.organizationId, action: 'security.webhook_signature_invalid', entityType: 'channel', entityId: channel.id });
      throw new AppError(401, 'Assinatura inválida.', 'invalid_signature');
    }
    const eventKey = `${channel.id}:${sha256(body)}`;
    const created = await this.prisma.webhookEvent.createMany({
      data: [{ organizationId: channel.organizationId, channelId: channel.id, provider: channel.kind, eventKey, payload: payload as Prisma.InputJsonValue }],
      skipDuplicates: true,
    });
    await this.prisma.channel.update({ where: { id: channel.id }, data: { lastWebhookAt: new Date() } });
    if (created.count) {
      const ev = await this.prisma.webhookEvent.findUniqueOrThrow({ where: { provider_eventKey: { provider: channel.kind, eventKey } } });
      await this.queues.add('inbound', 'event', { eventId: ev.id }, { jobId: ev.id });
      return { accepted: true, duplicate: false, eventId: ev.id };
    }
    return { accepted: true, duplicate: true };
  }

  // ---------------------------------------------------------------- processamento (worker)

  async processEvent(eventId: string, final = false) {
    const ev = await this.prisma.webhookEvent.findUnique({ where: { id: eventId } });
    if (!ev || ev.status === 'processed' || ev.status === 'ignored') return;
    const channel = ev.channelId ? await this.prisma.channel.findUnique({ where: { id: ev.channelId } }) : null;
    if (!channel) {
      await this.prisma.webhookEvent.update({ where: { id: ev.id }, data: { status: 'ignored', error: 'Canal inexistente', processedAt: new Date() } });
      return;
    }
    await this.prisma.webhookEvent.update({ where: { id: ev.id }, data: { attempts: { increment: 1 } } });
    try {
      const { events } = this.providers.for(channel).parseWebhook(ev.payload);
      for (const e of events) {
        if (e.kind === 'message') await this.handleMessage(channel, e);
        else {
          const found = await this.messaging.applyStatus(channel.id, e.externalId, e.status, e.timestamp, e.error);
          // status pode chegar antes de gravarmos o id externo do envio: tenta de novo por alguns minutos
          if (!found && Date.now() - ev.receivedAt.getTime() < 3 * 60_000 && !final) {
            throw new ProviderError(`Mensagem ${e.externalId} ainda não registrada`, true);
          }
        }
      }
      await this.prisma.webhookEvent.update({ where: { id: ev.id }, data: { status: events.length ? 'processed' : 'ignored', processedAt: new Date(), error: null } });
    } catch (e) {
      await this.prisma.webhookEvent.update({ where: { id: ev.id }, data: { status: 'failed', error: (e as Error).message.slice(0, 1000) } });
      if (e instanceof ProviderError && !e.retryable) return;
      throw e;
    }
  }

  private async handleMessage(channel: Channel, ev: InboundMessageEvent) {
    const orgId = channel.organizationId;
    const settings = await this.org.settings(orgId);
    const e164 = '+' + ev.from.replace(/\D/g, '');

    const result = await this.prisma.$transaction(
      async (tx) => {
        // serializa mensagens do mesmo cliente: rajadas não abrem dois protocolos
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${channel.id + ':' + e164}))`;

        const dup = await tx.message.findUnique({ where: { channelId_externalId: { channelId: channel.id, externalId: ev.externalId } } });
        if (dup) return null;

        let phone = await tx.contactPhone.findFirst({ where: { organizationId: orgId, OR: [{ e164 }, { waId: ev.from }] } });
        if (!phone) {
          const contact = await tx.contact.create({
            data: { organizationId: orgId, name: ev.profileName?.trim() || e164, phones: { create: { organizationId: orgId, e164, waId: ev.from } } },
            include: { phones: true },
          });
          phone = contact.phones[0];
        } else if (!phone.waId) {
          phone = await tx.contactPhone.update({ where: { id: phone.id }, data: { waId: ev.from } });
        }
        const contact = await tx.contact.findUniqueOrThrow({ where: { id: phone.contactId } });
        let conv = await tx.conversation.upsert({
          where: { channelId_contactId: { channelId: channel.id, contactId: contact.id } },
          create: { organizationId: orgId, channelId: channel.id, contactId: contact.id },
          update: {},
        });

        const botState = conv.botState as BotState | null;
        let ticket: Ticket | null = conv.currentTicketId ? await tx.ticket.findUnique({ where: { id: conv.currentTicketId } }) : null;
        let newTicket = false;
        let reopened = false;
        let surveyHandled: { kind: 'score' | 'comment'; ticketId: string } | null = null;

        // pesquisa de satisfação pendente (após encerramento)
        const activeTicket = ticket && (ACTIVE_STATUSES as readonly string[]).includes(ticket.status);
        if (!activeTicket && botState && (botState.step === 'survey' || botState.step === 'survey_comment')) {
          const text = (ev.text ?? '').trim();
          const fresh = Date.now() - (botState.at ?? 0) < 24 * 3600_000;
          if (fresh && botState.step === 'survey' && /^[1-5]$/.test(text)) {
            surveyHandled = { kind: 'score', ticketId: botState.ticketId };
            await tx.satisfactionSurvey.updateMany({ where: { ticketId: botState.ticketId }, data: { score: Number(text), status: 'answered', answeredAt: new Date() } });
            await tx.ticket.update({ where: { id: botState.ticketId }, data: { rating: Number(text) } });
            conv = await tx.conversation.update({ where: { id: conv.id }, data: { botState: { step: 'survey_comment', ticketId: botState.ticketId, at: Date.now() } } });
          } else if (botState.step === 'survey_comment' && Date.now() - (botState.at ?? 0) < settings.surveyCommentMinutes * 60_000 && text && ev.type === 'text') {
            surveyHandled = { kind: 'comment', ticketId: botState.ticketId };
            await tx.satisfactionSurvey.updateMany({ where: { ticketId: botState.ticketId }, data: { comment: text.slice(0, 2000) } });
            conv = await tx.conversation.update({ where: { id: conv.id }, data: { botState: Prisma.DbNull } });
          } else {
            conv = await tx.conversation.update({ where: { id: conv.id }, data: { botState: Prisma.DbNull } });
          }
          if (surveyHandled) ticket = await tx.ticket.findUniqueOrThrow({ where: { id: surveyHandled.ticketId } });
        }

        if (!surveyHandled) {
          if (ticket && ticket.status === 'resolved' && ticket.resolvedAt && Date.now() - ticket.resolvedAt.getTime() < settings.reopenWindowHours * 3600_000) {
            ticket = await this.state.setStatus(tx, ticket, 'reopened', null, 'Cliente respondeu após a resolução');
            reopened = true;
          } else if (!ticket || !(ACTIVE_STATUSES as readonly string[]).includes(ticket.status)) {
            if (ticket && ticket.status === 'resolved') {
              await this.state.setStatus(tx, ticket, 'closed', null, 'Prazo de reabertura expirado');
            }
            const links = await tx.contactCompany.findMany({ where: { contactId: contact.id } });
            ticket = await this.tickets.createTicket(tx, {
              organizationId: orgId,
              conversationId: conv.id,
              contactId: contact.id,
              channelId: channel.id,
              companyId: links.length === 1 ? links[0].companyId : null,
              origin: 'inbound',
            });
            newTicket = true;
          }
        }
        const t = ticket!;

        const media = ev.media;
        const msg = await tx.message.create({
          data: {
            organizationId: orgId,
            channelId: channel.id,
            conversationId: conv.id,
            ticketId: t.id,
            direction: 'inbound',
            authorType: 'contact',
            authorName: contact.name,
            type: ev.type,
            body: ev.text ?? null,
            externalId: ev.externalId,
            status: 'received',
            createdAt: ev.timestamp > new Date() ? new Date() : ev.timestamp,
            replyToId: ev.replyToExternalId
              ? (await tx.message.findUnique({ where: { channelId_externalId: { channelId: channel.id, externalId: ev.replyToExternalId } }, select: { id: true } }))?.id
              : undefined,
            meta: media ? ({ media } as Prisma.InputJsonValue) : undefined,
          },
        });
        let attachmentId: string | null = null;
        if (media) {
          const a = await tx.attachment.create({
            data: {
              organizationId: orgId,
              messageId: msg.id,
              ticketId: t.id,
              fileName: media.fileName || `${ev.type}-${ev.externalId.slice(-8)}`,
              mimeType: media.mimeType || 'application/octet-stream',
              externalMediaId: media.id,
              status: 'pending',
            },
          });
          attachmentId = a.id;
        }

        const now = new Date();
        if (!surveyHandled) {
          await tx.ticket.update({
            where: { id: t.id },
            data: { unreadCount: { increment: 1 }, lastCustomerMessageAt: now, lastMessageAt: now, lastMessagePreview: previewOf(msg, media?.fileName) },
          });
          if (t.status === 'awaiting_customer' || t.status === 'scheduled') {
            await this.state.setStatus(tx, await tx.ticket.findUniqueOrThrow({ where: { id: t.id } }), 'in_progress', null, 'Cliente respondeu');
          }
        }
        const lastInbound = conv.lastInboundAt && conv.lastInboundAt > ev.timestamp ? conv.lastInboundAt : ev.timestamp;
        await tx.conversation.update({ where: { id: conv.id }, data: { lastInboundAt: lastInbound > now ? now : lastInbound, lastMessageAt: now } });

        return { ticket: await tx.ticket.findUniqueOrThrow({ where: { id: t.id } }), conv, msg, newTicket, reopened, surveyHandled, attachmentId, botState: conv.botState as BotState | null };
      },
      { timeout: 20_000 },
    );
    if (!result) return; // duplicada

    const { ticket, msg, newTicket, reopened, surveyHandled, attachmentId } = result;
    if (attachmentId) await this.queues.add('media', 'download', { attachmentId }, { jobId: `media:${attachmentId}` });
    this.rt.ticket(ticket, newTicket ? 'ticket.created' : 'message.created', [], { conversationId: ticket.conversationId, messageId: msg.id });

    if (surveyHandled) {
      await this.messaging.sendAuto(ticket.id, surveyHandled.kind === 'score' ? 'survey_thanks' : 'survey_comment_thanks', { author: 'bot' });
      if (surveyHandled.kind === 'score' && ticket.assigneeId) {
        const sup = await this.notifications.supervisorsOf(ticket.currentDepartmentId);
        const score = Number((ev.text ?? '').trim());
        if (score <= 2) await this.notifications.notify({ organizationId: orgId, userIds: sup, type: 'survey.low', title: `Avaliação ${score}/5 — ${ticket.protocol}`, ticketId: ticket.id });
      }
      return;
    }

    if (newTicket) return this.startFlow(channel, ticket);
    if (reopened) {
      if (ticket.assigneeId) {
        await this.notifications.notify({ organizationId: orgId, userIds: [ticket.assigneeId], type: 'ticket.reopened', title: `Cliente retomou o protocolo ${ticket.protocol}`, ticketId: ticket.id });
      } else await this.routing.distribute(ticket.id);
      return;
    }
    const st = result.botState;
    if (st && (st.step === 'menu' || st.step === 'company') && st.ticketId === ticket.id && ticket.status === 'new') {
      return this.handleBotAnswer(channel, ticket, st, ev);
    }
  }

  // ---------------------------------------------------------------- automações / chatbot

  async botFlow(channel: Channel): Promise<BotFlow> {
    const raw = channel.botFlow as unknown as BotFlow | null;
    if (raw?.options?.length) return Object.assign({ maxAttempts: 2, askCompany: true, enabled: true }, raw);
    const deps = await this.org.departments(channel.organizationId);
    return {
      enabled: true,
      maxAttempts: 2,
      askCompany: true,
      options: DEFAULT_BOT_MENU.map((o) => ({ key: o.key, label: o.label, human: o.human, departmentId: deps.find((d) => d.code === o.code)?.id ?? null })),
    };
  }

  private menuText(flow: BotFlow) {
    return flow.options.map((o) => `${o.key} — ${o.label}`).join('\n');
  }

  private async startFlow(channel: Channel, ticket: Ticket) {
    const cal = await this.org.calendar(ticket.organizationId, null);
    const now = new Date();
    if (!isWithinBusinessHours(now, cal)) {
      const holiday = holidayOn(now, cal);
      const custom = holiday ? (cal.holidays as { dateStart: string; dateEnd: string; message?: string | null }[]).find((h) => h.message) : undefined;
      if (custom?.message) await this.messaging.sendSystemText(ticket, custom.message.replace(/\{\{\s*protocolo\s*\}\}/g, ticket.protocol));
      else await this.messaging.sendAuto(ticket.id, holiday ? 'holiday' : 'out_of_hours');
    } else {
      await this.messaging.sendAuto(ticket.id, 'opening');
    }
    const flow = await this.botFlow(channel);
    if (flow.enabled && flow.options.length) {
      const header = await this.org.autoMessage(ticket.organizationId, 'bot_menu');
      const head = header ? render(header, await this.messaging.vars(ticket.id)).text : '';
      await this.messaging.sendSystemText(ticket, `${head}\n\n${this.menuText(flow)}`.trim(), 'bot');
      await this.prisma.conversation.update({ where: { id: ticket.conversationId }, data: { botState: { step: 'menu', ticketId: ticket.id, attempts: 0 } } });
      return;
    }
    await this.finalizeRouting(ticket.id, (await this.org.defaultDepartment(ticket.organizationId))?.id ?? null, null);
  }

  private async handleBotAnswer(channel: Channel, ticket: Ticket, st: BotState, ev: InboundMessageEvent) {
    const flow = await this.botFlow(channel);
    const answer = norm(ev.text ?? '');
    if (st.step === 'menu') {
      const opt = flow.options.find((o) => norm(o.key) === answer || norm(o.label) === answer);
      if (!opt) {
        const attempts = (st.attempts ?? 0) + 1;
        if (attempts >= flow.maxAttempts) {
          await this.messaging.sendAuto(ticket.id, 'bot_to_human', { author: 'bot' });
          return this.finalizeRouting(ticket.id, (await this.org.defaultDepartment(ticket.organizationId))?.id ?? null, null);
        }
        const invalid = (await this.org.autoMessage(ticket.organizationId, 'bot_invalid')) ?? '';
        await this.messaging.sendSystemText(ticket, `${invalid}\n\n${this.menuText(flow)}`.trim(), 'bot');
        await this.prisma.conversation.update({ where: { id: ticket.conversationId }, data: { botState: { ...st, attempts } as unknown as Prisma.InputJsonValue } });
        return;
      }
      const deptId = opt.departmentId ?? (await this.org.defaultDepartment(ticket.organizationId))?.id ?? null;
      if (opt.human) await this.messaging.sendAuto(ticket.id, 'bot_to_human', { author: 'bot' });
      await this.prisma.ticket.update({ where: { id: ticket.id }, data: { currentDepartmentId: deptId, initialDepartmentId: deptId, subject: ticket.subject ?? opt.label } });

      // identificação da empresa antes de tratar informações confidenciais (seção 14)
      const links = await this.prisma.contactCompany.findMany({ where: { contactId: ticket.contactId }, include: { company: true }, orderBy: { createdAt: 'asc' } });
      if (flow.askCompany && links.length > 1 && !ticket.companyId) {
        const q = (await this.org.autoMessage(ticket.organizationId, 'bot_company_question')) ?? 'A qual empresa se refere?';
        const list = links.map((l, i) => `${i + 1} — ${l.company.tradeName || l.company.legalName}`).join('\n');
        await this.messaging.sendSystemText(ticket, `${q}\n\n${list}`, 'bot');
        await this.prisma.conversation.update({ where: { id: ticket.conversationId }, data: { botState: { step: 'company', ticketId: ticket.id, attempts: 0, companyIds: links.map((l) => l.companyId) } } });
        return;
      }
      return this.finalizeRouting(ticket.id, deptId, null);
    }
    if (st.step === 'company') {
      const idx = Number(answer) - 1;
      const companyId = st.companyIds?.[idx];
      if (!companyId && (st.attempts ?? 0) + 1 < flow.maxAttempts) {
        await this.messaging.sendSystemText(ticket, 'Por favor, responda com o número da empresa.', 'bot');
        await this.prisma.conversation.update({ where: { id: ticket.conversationId }, data: { botState: { ...st, attempts: (st.attempts ?? 0) + 1 } as unknown as Prisma.InputJsonValue } });
        return;
      }
      return this.finalizeRouting(ticket.id, ticket.currentDepartmentId, companyId ?? null);
    }
  }

  private async finalizeRouting(ticketId: string, departmentId: string | null, companyId: string | null) {
    const t = await this.prisma.$transaction(async (tx) => {
      const cur = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId } });
      await tx.ticket.update({
        where: { id: ticketId },
        data: { currentDepartmentId: departmentId, initialDepartmentId: cur.initialDepartmentId ?? departmentId, ...(companyId ? { companyId } : {}) },
      });
      await tx.conversation.update({ where: { id: cur.conversationId }, data: { botState: Prisma.DbNull } });
      const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId } });
      const r = fresh.status === 'new' ? await this.state.setStatus(tx, fresh, 'awaiting_distribution', null, 'Triagem concluída') : fresh;
      await this.sla.apply(tx, ticketId);
      if (departmentId) {
        const dept = await this.org.department(fresh.organizationId, departmentId);
        await this.messaging.systemEvent(tx, fresh, `Direcionado para ${dept?.name ?? 'departamento'} pela triagem automática.`, { event: 'routed', departmentId });
      }
      return r;
    });
    this.rt.ticket(t, 'ticket.updated');
    await this.routing.distribute(ticketId);
  }

  // ---------------------------------------------------------------- mídia (worker)

  async processMedia(attachmentId: string, final = false) {
    const a = await this.prisma.attachment.findUnique({ where: { id: attachmentId }, include: { message: { include: { conversation: { include: { channel: true } } } } } });
    if (!a || a.status === 'ready' || !a.message) return;
    const channel = a.message.conversation.channel;
    const media = (a.message.meta as any)?.media;
    try {
      const d = await this.providers.for(channel).downloadMedia(channel, media ?? { id: a.externalMediaId });
      const safe = a.fileName.replace(/[^\w.\-]+/g, '_').slice(-120);
      const key = `org/${a.organizationId}/tickets/${a.ticketId ?? 'none'}/${a.id}-${safe}`;
      const stored = await this.storage.put(key, d.stream, d.mimeType, config().UPLOAD_MAX_MB * 1024 * 1024);
      await this.prisma.attachment.update({
        where: { id: a.id },
        data: { storageKey: key, sizeBytes: stored.size, sha256: stored.sha256, mimeType: d.mimeType || a.mimeType, status: 'ready', error: null },
      });
      if (media?.dataBase64) await this.prisma.message.update({ where: { id: a.message.id }, data: { meta: { media: { ...media, dataBase64: undefined } } } });
      if (a.ticketId) {
        const t = await this.prisma.ticket.findUnique({ where: { id: a.ticketId } });
        if (t) this.rt.ticket(t, 'message.updated', [], { messageId: a.message.id });
      }
    } catch (e) {
      const retryable = !(e instanceof ProviderError) || e.retryable;
      if (!retryable || final) {
        await this.prisma.attachment.update({ where: { id: a.id }, data: { status: 'failed', error: (e as Error).message.slice(0, 500) } });
        if (!retryable) return;
      }
      throw e;
    }
  }
}
