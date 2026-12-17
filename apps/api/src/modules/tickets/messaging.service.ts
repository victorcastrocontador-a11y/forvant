import { Injectable, Logger } from '@nestjs/common';
import { Attachment, DeliveryStatus, Message, MessageAuthor, MessageType, Prisma, Ticket } from '@prisma/client';
import { AuthUser } from '../../common/auth';
import { badRequest, conflict, notFound } from '../../common/errors';
import { firstName, formatDateBR, render, TemplateVars } from '../../common/template';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { QueuesService } from '../../infra/queues.service';
import { RealtimeService } from '../../infra/realtime.service';
import { StorageService } from '../../infra/storage.service';
import { OutboundMessage, ProviderError } from '../channels/provider';
import { ProvidersService } from '../channels/providers.service';
import { OrgService } from '../org/org.service';
import { TicketStateService } from './ticket-state.service';

const STATUS_RANK: Record<DeliveryStatus, number> = { received: 0, queued: 0, sent: 1, delivered: 2, read: 3, failed: 9 };
export const WINDOW_MS = 24 * 3600_000;

export function mediaTypeFor(mime: string): MessageType {
  if (/^image\/(jpeg|png|webp)$/.test(mime)) return 'image';
  if (/^video\/(mp4|3gpp)$/.test(mime)) return 'video';
  if (/^audio\//.test(mime)) return 'audio';
  return 'document';
}

export function previewOf(m: { type: MessageType; body?: string | null }, fileName?: string) {
  const labels: Partial<Record<MessageType, string>> = {
    image: 'Imagem', document: 'Documento', audio: 'Áudio', video: 'Vídeo', sticker: 'Figurinha', location: 'Localização', contacts: 'Contato', template: 'Modelo',
  };
  const text = (m.body ?? '').replace(/\s+/g, ' ').trim();
  if (m.type === 'text' || m.type === 'interactive' || m.type === 'reaction') return text.slice(0, 140);
  return `[${labels[m.type] ?? 'Mensagem'}${fileName ? ': ' + fileName : ''}]${text ? ' ' + text : ''}`.slice(0, 140);
}

export interface SendAgentInput {
  clientMessageId: string;
  body?: string | null;
  attachmentIds?: string[];
  replyToId?: string | null;
}

@Injectable()
export class MessagingService {
  private readonly log = new Logger('Mensagens');

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly providers: ProvidersService,
    private readonly storage: StorageService,
    private readonly queues: QueuesService,
    private readonly rt: RealtimeService,
    private readonly state: TicketStateService,
  ) {}

  /** Variáveis dinâmicas para mensagens automáticas e respostas rápidas. */
  async vars(ticketId: string, agent?: { displayName: string; fullName?: string } | null, departmentId?: string | null): Promise<TemplateVars> {
    const t = await this.prisma.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      include: { contact: { include: { phones: true } }, company: true, assignee: true },
    });
    const org = await this.org.org(t.organizationId);
    const dept = await this.org.department(t.organizationId, departmentId ?? t.currentDepartmentId);
    const who = agent ?? (t.assignee ? { displayName: t.assignee.displayName } : null);
    const now = new Date();
    return {
      cliente: { nome: t.contact.name, primeiro_nome: firstName(t.contact.name), telefone: t.contact.phones[0]?.e164 },
      empresa: t.company
        ? { nome: t.company.tradeName || t.company.legalName, razao_social: t.company.legalName, nome_fantasia: t.company.tradeName, cnpj: t.company.cnpj }
        : undefined,
      atendente: { nome: who?.displayName ?? (dept ? `Equipe — ${dept.name}` : null), departamento: dept?.name },
      departamento: dept?.name,
      protocolo: t.protocol,
      data: formatDateBR(now, org.timezone),
      hora: new Intl.DateTimeFormat('pt-BR', { timeZone: org.timezone, hour: '2-digit', minute: '2-digit' }).format(now),
      prazo: formatDateBR(t.dueAt, org.timezone, true),
      organizacao: { nome: org.name },
    };
  }

  /** Cria e enfileira uma mensagem automática (texto configurável pelo administrador). Retorna null se desativada. */
  async sendAuto(ticketId: string, key: string, opts: { author?: MessageAuthor; agent?: { displayName: string } | null; departmentId?: string | null; suffix?: string } = {}) {
    const t = await this.prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    const tpl = await this.org.autoMessage(t.organizationId, key);
    if (!tpl) return null;
    const { text } = render(tpl, await this.vars(ticketId, opts.agent, opts.departmentId));
    return this.sendSystemText(t, text + (opts.suffix ? `\n\n${opts.suffix}` : ''), opts.author ?? 'automation', { autoKey: key });
  }

  async sendSystemText(t: Ticket, text: string, author: MessageAuthor = 'automation', meta?: Record<string, unknown>) {
    const conv = await this.prisma.conversation.findUniqueOrThrow({ where: { id: t.conversationId } });
    if (!this.windowOpen(conv.lastInboundAt)) {
      this.log.warn(`Mensagem automática não enviada (janela de 24 h fechada) — ${t.protocol}`);
      return null;
    }
    const msg = await this.prisma.message.create({
      data: {
        organizationId: t.organizationId,
        channelId: t.channelId,
        conversationId: t.conversationId,
        ticketId: t.id,
        direction: 'outbound',
        authorType: author,
        authorName: author === 'bot' ? 'Assistente virtual' : 'Mensagem automática',
        type: 'text',
        body: text,
        bodySent: text,
        status: 'queued',
        meta: meta as Prisma.InputJsonValue,
      },
    });
    await this.touch(t, msg);
    await this.enqueue(msg.id);
    return msg;
  }

  /** Mensagem de sistema que aparece só na linha do tempo interna (não vai ao cliente). */
  async systemEvent(tx: Tx, t: Pick<Ticket, 'id' | 'organizationId' | 'channelId' | 'conversationId'>, text: string, meta?: Record<string, unknown>) {
    return tx.message.create({
      data: {
        organizationId: t.organizationId,
        channelId: t.channelId,
        conversationId: t.conversationId,
        ticketId: t.id,
        direction: 'system',
        authorType: 'system',
        type: 'text',
        body: text,
        status: 'received',
        meta: meta as Prisma.InputJsonValue,
      },
    });
  }

  windowOpen(lastInboundAt: Date | null | undefined, now = Date.now()) {
    return !!lastInboundAt && now - lastInboundAt.getTime() < WINDOW_MS;
  }

  /** Identificação profissional (seção 7) conforme o modo configurado. */
  async signatureFor(t: Ticket, user: Pick<AuthUser, 'id' | 'displayName'>): Promise<string | null> {
    const settings = await this.org.settings(t.organizationId);
    if (settings.signatureMode === 'none') return null;
    const dept = await this.org.department(t.organizationId, t.currentDepartmentId);
    const sig = render(settings.signatureFormat, { atendente: { nome: user.displayName, departamento: dept?.name ?? '' } }).text;
    if (settings.signatureMode === 'every_message') return sig;
    const last = await this.prisma.message.findFirst({
      where: { ticketId: t.id, authorUserId: user.id, direction: 'outbound', status: { not: 'failed' } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (!last) return sig;
    if (settings.signatureMode === 'first_and_after_transfer') {
      const transfer = await this.prisma.ticketTransfer.findFirst({ where: { ticketId: t.id, createdAt: { gt: last.createdAt } } });
      if (transfer) return sig;
    }
    return null;
  }

  /** Envio pelo atendente. A autorização (responsável/intervenção) é verificada antes pelo AccessService. */
  async sendAgent(user: AuthUser, t: Ticket, input: SendAgentInput) {
    const body = input.body?.trim() || null;
    const attachmentIds = input.attachmentIds ?? [];
    if (!body && !attachmentIds.length) throw badRequest('Digite uma mensagem ou anexe um arquivo.');
    if (['closed', 'cancelled'].includes(t.status)) throw conflict('Protocolo encerrado. Abra um novo protocolo para responder.', 'ticket_closed');

    // idempotência: duplo clique / reenvio após queda de conexão
    const existing = await this.prisma.message.findUnique({
      where: { authorUserId_clientMessageId: { authorUserId: user.id, clientMessageId: input.clientMessageId } },
    });
    if (existing) return [existing];

    const conv = await this.prisma.conversation.findUniqueOrThrow({ where: { id: t.conversationId } });
    if (!this.windowOpen(conv.lastInboundAt)) {
      throw conflict('A janela de 24 horas do WhatsApp está fechada. Envie um modelo aprovado para retomar a conversa.', 'window_closed');
    }
    const attachments = attachmentIds.length
      ? await this.prisma.attachment.findMany({ where: { id: { in: attachmentIds }, organizationId: t.organizationId, uploadedById: user.id, messageId: null, noteId: null, status: 'ready' } })
      : [];
    if (attachments.length !== attachmentIds.length) throw badRequest('Anexo inválido ou já utilizado.');
    if (input.replyToId) {
      const r = await this.prisma.message.findFirst({ where: { id: input.replyToId, conversationId: t.conversationId } });
      if (!r) throw notFound('Mensagem respondida');
    }

    const signature = await this.signatureFor(t, user);
    const dept = await this.org.department(t.organizationId, t.currentDepartmentId);
    const isIntervention = t.assigneeId !== user.id;
    const withSig = (text: string | null) => (signature ? (text ? `${signature}\n\n${text}` : signature) : text);
    const base = {
      organizationId: t.organizationId,
      channelId: t.channelId,
      conversationId: t.conversationId,
      ticketId: t.id,
      direction: 'outbound' as const,
      authorType: 'user' as const,
      authorUserId: user.id,
      authorName: user.displayName,
      authorDepartment: dept?.name ?? null,
      status: 'queued' as const,
      isIntervention,
      replyToId: input.replyToId ?? null,
    };

    const created = await this.prisma.$transaction(async (tx) => {
      const msgs: Message[] = [];
      if (!attachments.length) {
        msgs.push(await tx.message.create({ data: { ...base, type: 'text', body, bodySent: withSig(body), clientMessageId: input.clientMessageId } }));
      } else {
        // um envio por anexo; o texto vai como legenda do primeiro (ou separado, se for áudio)
        let textPending = body;
        let first = true;
        for (const a of attachments) {
          const type = mediaTypeFor(a.mimeType);
          const caption = type !== 'audio' && first ? textPending : null;
          if (caption) textPending = null;
          const m = await tx.message.create({
            data: {
              ...base,
              type,
              body: caption,
              bodySent: first ? withSig(caption) : caption,
              clientMessageId: first ? input.clientMessageId : `${input.clientMessageId}:${a.id}`,
            },
          });
          await tx.attachment.update({ where: { id: a.id }, data: { messageId: m.id, ticketId: t.id } });
          msgs.push(m);
          first = false;
        }
        if (textPending) {
          msgs.push(await tx.message.create({ data: { ...base, type: 'text', body: textPending, bodySent: textPending, clientMessageId: `${input.clientMessageId}:text` } }));
        }
      }
      const now = new Date();
      const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
      const last = msgs[msgs.length - 1];
      const patch: Prisma.TicketUpdateInput = {
        lastAgentMessageAt: now,
        lastMessageAt: now,
        lastMessagePreview: previewOf(last, attachments[attachments.length - 1]?.fileName),
        unreadCount: 0,
      };
      if (!fresh.firstHumanResponseAt) patch.firstHumanResponseAt = now;
      await tx.ticket.update({ where: { id: t.id }, data: patch });
      await tx.conversation.update({ where: { id: t.conversationId }, data: { lastMessageAt: now } });
      if (['awaiting_agent', 'reopened', 'new', 'awaiting_distribution'].includes(fresh.status)) {
        await this.state.setStatus(tx, await tx.ticket.findUniqueOrThrow({ where: { id: t.id } }), 'in_progress', user.id, 'Primeira resposta do atendente');
      }
      return msgs;
    });

    for (const m of created) await this.enqueue(m.id);
    this.rt.ticket(t, 'message.created', [], { conversationId: t.conversationId });
    return created;
  }

  async enqueue(messageId: string) {
    await this.queues.add('outbound', 'send', { messageId }, { jobId: `out:${messageId}:${Date.now()}` });
  }

  private async touch(t: Ticket, msg: Message) {
    const now = new Date();
    await this.prisma.ticket.update({ where: { id: t.id }, data: { lastMessageAt: now, lastMessagePreview: previewOf(msg) } });
    await this.prisma.conversation.update({ where: { id: t.conversationId }, data: { lastMessageAt: now } });
    this.rt.ticket(t, 'message.created', [], { conversationId: t.conversationId });
  }

  /** Worker: envia a mensagem ao provedor. final=true indica a última tentativa. */
  async processOutbound(messageId: string, final = false): Promise<'sent' | 'skipped' | 'failed'> {
    const m = await this.prisma.message.findUnique({
      where: { id: messageId },
      include: { attachments: true, conversation: { include: { channel: true, contact: { include: { phones: true } } } }, replyTo: true, ticket: true },
    });
    if (!m || m.direction !== 'outbound' || m.status !== 'queued') return 'skipped';
    const channel = m.conversation.channel;
    const phone = m.conversation.contact.phones.find((p) => p.isPrimary) ?? m.conversation.contact.phones[0];
    try {
      if (!phone) throw new ProviderError('Contato sem telefone.', false);
      const isTemplate = m.type === 'template';
      if (!isTemplate && !this.windowOpen(m.conversation.lastInboundAt)) {
        throw new ProviderError('Janela de 24 horas encerrada: envie um modelo aprovado.', false, 'window_closed');
      }
      const out: OutboundMessage = { to: phone.waId ?? phone.e164.replace(/\D/g, ''), type: 'text', replyToExternalId: m.replyTo?.externalId ?? undefined };
      if (isTemplate) {
        out.type = 'template';
        out.template = { name: m.templateName!, language: (m.meta as any)?.language ?? 'pt_BR', params: (m.templateParams as string[]) ?? [] };
      } else if (m.attachments[0]) {
        const a: Attachment = m.attachments[0];
        if (!a.storageKey) throw new ProviderError('Anexo indisponível.', false);
        out.type = mediaTypeFor(a.mimeType) as OutboundMessage['type'];
        out.media = { buffer: await this.storage.getBuffer(a.storageKey), mimeType: a.mimeType, fileName: a.fileName, caption: m.bodySent ?? undefined };
      } else {
        out.text = m.bodySent ?? m.body ?? '';
      }
      const { externalId } = await this.providers.for(channel).send(channel, out);
      await this.prisma.message.updateMany({ where: { id: m.id, status: 'queued' }, data: { externalId, status: 'sent', sentAt: new Date(), error: null } });
      if (m.ticket) this.rt.ticket(m.ticket, 'message.status', [], { messageId: m.id });
      return 'sent';
    } catch (e) {
      const err = e instanceof ProviderError ? e : new ProviderError((e as Error).message, true);
      if (!err.retryable || final) {
        await this.prisma.message.update({ where: { id: m.id }, data: { status: 'failed', error: err.message.slice(0, 1000) } });
        await this.prisma.channel.update({ where: { id: channel.id }, data: { lastError: err.message.slice(0, 500) } });
        if (m.ticket) this.rt.ticket(m.ticket, 'message.status', [], { messageId: m.id });
        this.log.warn(`Falha definitiva no envio ${m.id}: ${err.message}`);
        if (!err.retryable) return 'failed';
      }
      throw err;
    }
  }

  /** Atualização de status vinda do webhook. Só avança (sent < delivered < read). */
  async applyStatus(channelId: string, externalId: string, status: 'sent' | 'delivered' | 'read' | 'failed', at: Date, error?: string) {
    const m = await this.prisma.message.findUnique({ where: { channelId_externalId: { channelId, externalId } }, include: { ticket: true } });
    if (!m) return false;
    if (status !== 'failed' && STATUS_RANK[m.status] >= STATUS_RANK[status] && m.status !== 'queued') return true;
    if (status === 'failed' && m.status === 'read') return true;
    const data: Prisma.MessageUpdateInput = { status };
    if (status === 'delivered') data.deliveredAt = at;
    if (status === 'read') {
      data.readAt = at;
      data.deliveredAt = m.deliveredAt ?? at;
    }
    if (status === 'failed') data.error = error ?? 'Falha informada pelo WhatsApp';
    await this.prisma.message.update({ where: { id: m.id }, data });
    if (m.ticket) this.rt.ticket(m.ticket, 'message.status', [], { messageId: m.id });
    return true;
  }

  async retry(messageId: string) {
    const r = await this.prisma.message.updateMany({ where: { id: messageId, status: 'failed', direction: 'outbound' }, data: { status: 'queued', error: null } });
    if (!r.count) throw conflict('Somente mensagens com falha podem ser reenviadas.');
    await this.enqueue(messageId);
  }

  /** Envio de modelo aprovado (fora da janela de 24 h). */
  async sendTemplate(user: AuthUser, t: Ticket, name: string, language: string, params: string[]) {
    const tpl = await this.prisma.messageTemplate.findFirst({ where: { channelId: t.channelId, name, language, status: 'APPROVED' } });
    if (!tpl) throw notFound('Modelo aprovado');
    const comps = (tpl.components as any[]) ?? [];
    const bodyText: string = comps.find((c) => String(c.type).toUpperCase() === 'BODY')?.text ?? name;
    const preview = bodyText.replace(/\{\{(\d+)\}\}/g, (_, i) => params[Number(i) - 1] ?? '');
    const dept = await this.org.department(t.organizationId, t.currentDepartmentId);
    const m = await this.prisma.message.create({
      data: {
        organizationId: t.organizationId,
        channelId: t.channelId,
        conversationId: t.conversationId,
        ticketId: t.id,
        direction: 'outbound',
        authorType: 'user',
        authorUserId: user.id,
        authorName: user.displayName,
        authorDepartment: dept?.name,
        type: 'template',
        body: preview,
        bodySent: preview,
        templateName: name,
        templateParams: params,
        meta: { language },
        status: 'queued',
        isIntervention: t.assigneeId !== user.id,
      },
    });
    await this.touch(t, m);
    await this.enqueue(m.id);
    return m;
  }
}
