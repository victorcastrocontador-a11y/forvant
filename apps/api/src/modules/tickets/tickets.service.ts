import { Injectable } from '@nestjs/common';
import { Prisma, Ticket, TicketOrigin, TicketPriority, TicketStatus } from '@prisma/client';
import { AuthUser, Ctx } from '../../common/auth';
import { ACTIVE_STATUSES, FINAL_STATUSES, STATUS_LABELS, PRIORITY_LABELS } from '../../common/defaults';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { RealtimeService } from '../../infra/realtime.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrgService } from '../org/org.service';
import { AccessService } from './access.service';
import { MessagingService } from './messaging.service';
import { RoutingService } from './routing.service';
import { SlaService } from './sla.service';
import { TicketStateService } from './ticket-state.service';

export const TICKET_VIEWS = [
  'all', 'mine', 'waiting', 'unassigned', 'in_progress', 'awaiting_customer', 'awaiting_internal', 'scheduled', 'closed', 'favorites', 'unread',
] as const;
export type TicketView = (typeof TICKET_VIEWS)[number];

export interface ListFilters {
  view?: TicketView;
  q?: string;
  departmentId?: string;
  assigneeId?: string;
  priority?: TicketPriority;
  status?: TicketStatus;
  from?: Date;
  to?: Date;
  contactId?: string;
  companyId?: string;
  cursor?: string;
  limit?: number;
}

const LIST_INCLUDE = {
  contact: { select: { id: true, name: true, phones: { select: { e164: true } } } },
  company: { select: { id: true, legalName: true, tradeName: true, cnpj: true } },
  assignee: { select: { id: true, displayName: true } },
  tags: { select: { id: true, name: true, color: true } },
} satisfies Prisma.TicketInclude;

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly access: AccessService,
    private readonly state: TicketStateService,
    private readonly sla: SlaService,
    private readonly messaging: MessagingService,
    private readonly routing: RoutingService,
    private readonly rt: RealtimeService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------- protocolo

  /**
   * Próximo número de protocolo FVT-AAAAMMDD-NNNNNN. O upsert bloqueia a linha do dia até o fim da
   * transação: chamadas simultâneas recebem números distintos e, se a transação falhar, o número é desfeito.
   */
  async nextProtocol(tx: Tx, organizationId: string): Promise<string> {
    const org = await this.org.org(organizationId);
    const rows = await tx.$queryRaw<{ day: string; last_value: number }[]>`
      INSERT INTO protocol_sequences (organization_id, day, last_value)
      VALUES (${organizationId}::uuid, (now() AT TIME ZONE ${org.timezone})::date, 1)
      ON CONFLICT (organization_id, day)
      DO UPDATE SET last_value = protocol_sequences.last_value + 1
      RETURNING to_char(day, 'YYYYMMDD') AS day, last_value`;
    const { day, last_value } = rows[0];
    return `${org.protocolPrefix}-${day}-${String(last_value).padStart(6, '0')}`;
  }

  async createTicket(
    tx: Tx,
    input: {
      organizationId: string;
      conversationId: string;
      contactId: string;
      channelId: string;
      companyId?: string | null;
      departmentId?: string | null;
      subject?: string | null;
      requestType?: string | null;
      priority?: TicketPriority;
      origin: TicketOrigin;
      createdBy?: string | null;
      setCurrent?: boolean;
    },
  ) {
    const protocol = await this.nextProtocol(tx, input.organizationId);
    const t = await tx.ticket.create({
      data: {
        organizationId: input.organizationId,
        protocol,
        conversationId: input.conversationId,
        contactId: input.contactId,
        channelId: input.channelId,
        companyId: input.companyId ?? null,
        currentDepartmentId: input.departmentId ?? null,
        initialDepartmentId: input.departmentId ?? null,
        subject: input.subject ?? null,
        requestType: input.requestType ?? null,
        priority: input.priority ?? 'normal',
        origin: input.origin,
        status: 'new',
      },
    });
    await tx.ticketStatusHistory.create({ data: { ticketId: t.id, toStatus: 'new', changedById: input.createdBy ?? null, reason: 'Protocolo aberto' } });
    if (input.setCurrent !== false) {
      await tx.conversation.update({ where: { id: input.conversationId }, data: { currentTicketId: t.id } });
    }
    await this.sla.apply(tx, t.id);
    return tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
  }

  /** Abertura manual (seção 5): solicitações distintas do mesmo cliente. */
  async openManual(ctx: Ctx, input: { contactId: string; channelId?: string | null; companyId?: string | null; departmentId: string; subject?: string | null; priority?: TicketPriority; assignToMe?: boolean; makeCurrent?: boolean }) {
    const u = ctx.user;
    const contact = await this.prisma.contact.findFirst({ where: { id: input.contactId, organizationId: u.organizationId, deletedAt: null }, include: { phones: true } });
    if (!contact) throw notFound('Cliente');
    if (!contact.phones.length) throw badRequest('O cliente não possui telefone cadastrado.');
    const channel = input.channelId
      ? await this.prisma.channel.findFirst({ where: { id: input.channelId, organizationId: u.organizationId } })
      : await this.prisma.channel.findFirst({ where: { organizationId: u.organizationId, status: 'active' }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
    if (!channel) throw badRequest('Nenhum canal de WhatsApp configurado.');
    const dept = await this.org.department(u.organizationId, input.departmentId);
    if (!dept) throw notFound('Departamento');
    if (input.companyId) {
      const link = await this.prisma.contactCompany.findUnique({ where: { contactId_companyId: { contactId: contact.id, companyId: input.companyId } } });
      if (!link) throw badRequest('A empresa não está vinculada a este cliente.');
    }
    const t = await this.prisma.$transaction(async (tx) => {
      const conv = await tx.conversation.upsert({
        where: { channelId_contactId: { channelId: channel.id, contactId: contact.id } },
        create: { organizationId: u.organizationId, channelId: channel.id, contactId: contact.id },
        update: {},
      });
      const makeCurrent = input.makeCurrent ?? !conv.currentTicketId;
      const created = await this.createTicket(tx, {
        organizationId: u.organizationId,
        conversationId: conv.id,
        contactId: contact.id,
        channelId: channel.id,
        companyId: input.companyId,
        departmentId: dept.id,
        subject: input.subject,
        priority: input.priority,
        origin: 'manual',
        createdBy: u.id,
        setCurrent: makeCurrent,
      });
      await this.messaging.systemEvent(tx, created, `Protocolo ${created.protocol} aberto manualmente por ${u.displayName}.`, { event: 'opened' });
      return this.state.setStatus(tx, created, 'awaiting_distribution', u.id, 'Abertura manual');
    });
    await this.audit.fromCtx(ctx, 'ticket.open_manual', 'ticket', t.id, { protocol: t.protocol });
    if (input.assignToMe && u.departmentIds.includes(dept.id)) {
      await this.routing.assign(t.id, u.id, 'claim', u.id, { expectedAssigneeId: null, skipIntro: true });
    } else {
      await this.routing.distribute(t.id);
    }
    this.rt.ticket(t, 'ticket.created');
    return this.detail(u, t.id);
  }

  // ---------------------------------------------------------------- consultas

  async list(u: AuthUser, f: ListFilters) {
    const scope = await this.access.scope(u);
    const and: Prisma.TicketWhereInput[] = [scope];
    const view = f.view ?? 'all';
    const active = { status: { in: [...ACTIVE_STATUSES] } };
    switch (view) {
      case 'mine': and.push({ assigneeId: u.id }, active); break;
      case 'waiting': and.push({ status: { in: ['new', 'awaiting_distribution', 'awaiting_agent', 'reopened'] } }); break;
      case 'unassigned': and.push({ assigneeId: null }, active); break;
      case 'in_progress': and.push({ status: 'in_progress' }); break;
      case 'awaiting_customer': and.push({ status: 'awaiting_customer' }); break;
      case 'awaiting_internal': and.push({ status: 'awaiting_internal' }); break;
      case 'scheduled': and.push({ status: 'scheduled' }); break;
      case 'closed': and.push({ status: { in: [...FINAL_STATUSES] } }); break;
      case 'favorites': and.push({ favorites: { some: { userId: u.id } } }); break;
      case 'unread': and.push({ unreadCount: { gt: 0 } }, active); break;
      default: break;
    }
    if (f.status) and.push({ status: f.status });
    if (f.departmentId) and.push({ currentDepartmentId: f.departmentId });
    if (f.assigneeId) and.push({ assigneeId: f.assigneeId });
    if (f.priority) and.push({ priority: f.priority });
    if (f.contactId) and.push({ contactId: f.contactId });
    if (f.companyId) and.push({ companyId: f.companyId });
    if (f.from) and.push({ openedAt: { gte: f.from } });
    if (f.to) and.push({ openedAt: { lte: f.to } });
    if (f.q?.trim()) {
      const q = f.q.trim();
      const digits = q.replace(/\D/g, '');
      const or: Prisma.TicketWhereInput[] = [
        { protocol: { contains: q.toUpperCase() } },
        { subject: { contains: q, mode: 'insensitive' } },
        { contact: { name: { contains: q, mode: 'insensitive' } } },
        { company: { legalName: { contains: q, mode: 'insensitive' } } },
        { company: { tradeName: { contains: q, mode: 'insensitive' } } },
      ];
      if (digits.length >= 4) {
        or.push({ contact: { phones: { some: { e164: { contains: digits } } } } }, { company: { cnpj: { contains: digits } } }, { contact: { cpf: { contains: digits } } });
      }
      and.push({ OR: or });
    }
    const limit = Math.min(f.limit ?? 50, 100);
    const rows = await this.prisma.ticket.findMany({
      where: { AND: and },
      include: { ...LIST_INCLUDE, favorites: { where: { userId: u.id }, select: { userId: true } } },
      orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take: limit + 1,
      ...(f.cursor ? { cursor: { id: f.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const data = rows.slice(0, limit).map(({ favorites, ...t }) => ({ ...t, favorite: favorites.length > 0 }));
    return { data, nextCursor: hasMore ? data[data.length - 1].id : null };
  }

  async counters(u: AuthUser) {
    const scope = await this.access.scope(u);
    const active = [...ACTIVE_STATUSES];
    const c = (w: Prisma.TicketWhereInput) => this.prisma.ticket.count({ where: { AND: [scope, w] } });
    const [all, mine, waiting, unassigned, in_progress, awaiting_customer, awaiting_internal, scheduled, favorites, unread, overdue] = await Promise.all([
      c({ status: { in: active } }),
      c({ assigneeId: u.id, status: { in: active } }),
      c({ status: { in: ['new', 'awaiting_distribution', 'awaiting_agent', 'reopened'] } }),
      c({ assigneeId: null, status: { in: active } }),
      c({ status: 'in_progress' }),
      c({ status: 'awaiting_customer' }),
      c({ status: 'awaiting_internal' }),
      c({ status: 'scheduled' }),
      c({ favorites: { some: { userId: u.id } } }),
      c({ unreadCount: { gt: 0 }, status: { in: active } }),
      c({ status: { in: active }, slaBreachedAt: { not: null } }),
    ]);
    return { all, mine, waiting, unassigned, in_progress, awaiting_customer, awaiting_internal, scheduled, favorites, unread, overdue };
  }

  async detail(u: AuthUser, id: string) {
    const t = await this.access.ticketFor(u, id);
    const full = await this.prisma.ticket.findUniqueOrThrow({
      where: { id: t.id },
      include: {
        ...LIST_INCLUDE,
        contact: {
          include: {
            phones: true,
            tags: true,
            companies: { include: { company: { select: { id: true, legalName: true, tradeName: true, cnpj: true, taxRegime: true } } } },
          },
        },
        company: { include: { owners: true } },
        conversation: { select: { id: true, lastInboundAt: true, currentTicketId: true, channel: { select: { id: true, name: true, kind: true, displayPhone: true } } } },
        favorites: { where: { userId: u.id } },
        survey: true,
      },
    });
    const history = await this.prisma.ticket.findMany({
      where: { AND: [await this.access.scope(u), { contactId: full.contactId }] },
      select: { id: true, protocol: true, status: true, subject: true, openedAt: true, closedAt: true, currentDepartmentId: true },
      orderBy: { openedAt: 'desc' },
      take: 30,
    });
    const documents = await this.prisma.attachment.findMany({
      where: { ticketId: t.id, status: 'ready' },
      select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true, noteId: true, messageId: true },
      orderBy: { createdAt: 'desc' },
    });
    const otherOpen = await this.prisma.ticket.findMany({
      where: { conversationId: full.conversationId, status: { in: [...ACTIVE_STATUSES] }, id: { not: full.id } },
      select: { id: true, protocol: true, subject: true },
    });
    const { favorites, ...rest } = full;
    return {
      ...rest,
      favorite: favorites.length > 0,
      statusLabel: STATUS_LABELS[full.status],
      priorityLabel: PRIORITY_LABELS[full.priority],
      windowOpen: this.messaging.windowOpen(full.conversation.lastInboundAt),
      isCurrent: full.conversation.currentTicketId === full.id,
      permissions: { reply: this.access.canReply(u, full), manage: this.access.canManage(u, full), claim: !full.assigneeId && u.permissions.has('ticket.claim') && (!full.currentDepartmentId || u.departmentIds.includes(full.currentDepartmentId)), supervise: this.access.supervises(u, full.currentDepartmentId) },
      protocolHistory: history,
      documents,
      otherOpenTickets: otherOpen,
    };
  }

  /** Linha do tempo: mensagens, notas internas, status, transferências, atribuições. */
  async timeline(u: AuthUser, id: string, opts: { allTickets?: boolean; before?: Date; limit?: number } = {}) {
    const t = await this.access.ticketFor(u, id);
    const limit = Math.min(opts.limit ?? 200, 500);
    const msgWhere: Prisma.MessageWhereInput = opts.allTickets
      ? { conversationId: t.conversationId, OR: [{ ticketId: null }, { ticket: await this.access.scope(u) }] }
      : { ticketId: t.id };
    if (opts.before) msgWhere.createdAt = { lt: opts.before };
    const messages = await this.prisma.message.findMany({
      where: msgWhere,
      include: {
        attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, status: true } },
        replyTo: { select: { id: true, body: true, type: true, authorName: true, direction: true } },
        ticket: { select: { protocol: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    const notes = await this.prisma.internalNote.findMany({
      where: { ticketId: t.id, deletedAt: null, ...(opts.before ? { createdAt: { lt: opts.before } } : {}) },
      include: { attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, status: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    const authorIds = [...new Set(notes.map((n) => n.authorId))];
    const authors = await this.prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, displayName: true } });
    const items = [
      ...messages.map((m) => ({ ...m, entry: 'message' as const })),
      ...notes.map((n) => ({ ...n, entry: 'note' as const, authorName: authors.find((a) => a.id === n.authorId)?.displayName })),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return { items, hasMore: messages.length === limit || notes.length === limit };
  }

  async history(u: AuthUser, id: string) {
    const t = await this.access.ticketFor(u, id);
    const [status, transfers, assignments] = await Promise.all([
      this.prisma.ticketStatusHistory.findMany({ where: { ticketId: t.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.ticketTransfer.findMany({ where: { ticketId: t.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.ticketAssignment.findMany({ where: { ticketId: t.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    return { status, transfers, assignments };
  }

  // ---------------------------------------------------------------- ações

  async claim(ctx: Ctx, id: string) {
    const u = ctx.user;
    const t = await this.access.ticketFor(u, id);
    if (t.assigneeId) throw conflict(t.assigneeId === u.id ? 'Você já é o responsável.' : 'Este protocolo já foi assumido por outra pessoa.', 'already_assigned');
    if (t.currentDepartmentId && !u.departmentIds.includes(t.currentDepartmentId) && !u.permissions.has('ticket.manage_all')) {
      throw forbidden('O protocolo pertence a outro departamento.');
    }
    await this.routing.assign(t.id, u.id, 'claim', u.id, { expectedAssigneeId: null });
    return this.detail(u, id);
  }

  async assign(ctx: Ctx, id: string, userId: string) {
    const u = ctx.user;
    const t = await this.access.ticketFor(u, id);
    if (!this.access.supervises(u, t.currentDepartmentId) || !u.permissions.has('ticket.assign')) throw forbidden();
    const target = await this.prisma.departmentUser.findFirst({ where: { userId, departmentId: t.currentDepartmentId ?? undefined } });
    if (t.currentDepartmentId && !target) throw badRequest('O atendente não pertence ao departamento do protocolo.');
    await this.routing.assign(t.id, userId, 'manual', u.id, { expectedAssigneeId: t.assigneeId });
    return this.detail(u, id);
  }

  async transfer(ctx: Ctx, id: string, input: { toDepartmentId?: string | null; toUserId?: string | null; reason: string; note?: string | null }) {
    const u = ctx.user;
    const t = await this.access.ticketFor(u, id);
    const canTransfer = (t.assigneeId === u.id && u.permissions.has('ticket.transfer')) || (this.access.supervises(u, t.currentDepartmentId) && u.permissions.has('ticket.assign'));
    if (!canTransfer) throw forbidden('Somente o responsável ou o supervisor podem transferir este protocolo.');
    if (['closed', 'cancelled', 'resolved'].includes(t.status)) throw conflict('Protocolo encerrado não pode ser transferido.');
    if (!input.reason?.trim()) throw badRequest('Informe o motivo da transferência.');
    const toDeptId = input.toDepartmentId ?? t.currentDepartmentId;
    const toDept = await this.org.department(u.organizationId, toDeptId);
    if (!toDept || !toDept.active) throw badRequest('Departamento de destino inválido.');
    let toUser: { id: string; displayName: string } | null = null;
    if (input.toUserId) {
      const m = await this.prisma.departmentUser.findFirst({ where: { departmentId: toDept.id, userId: input.toUserId, user: { active: true, organizationId: u.organizationId } }, include: { user: true } });
      if (!m) throw badRequest('O atendente de destino não pertence ao departamento escolhido.');
      toUser = m.user;
    }
    if (toDept.id === t.currentDepartmentId && (input.toUserId ?? null) === t.assigneeId) throw badRequest('Escolha um destino diferente do atual.');
    const fromDept = await this.org.department(u.organizationId, t.currentDepartmentId);
    const fromUser = t.assigneeId ? await this.prisma.user.findUnique({ where: { id: t.assigneeId }, select: { displayName: true } }) : null;

    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.ticket.updateMany({
        where: { id: t.id, version: t.version },
        data: { currentDepartmentId: toDept.id, assigneeId: toUser?.id ?? null, assignedAt: toUser ? new Date() : null, version: { increment: 1 } },
      });
      if (!r.count) throw conflict('O protocolo foi alterado por outra pessoa. Atualize a tela e tente novamente.', 'stale');
      await tx.ticketTransfer.create({
        data: { ticketId: t.id, fromDepartmentId: t.currentDepartmentId, toDepartmentId: toDept.id, fromUserId: t.assigneeId, toUserId: toUser?.id ?? null, performedById: u.id, reason: input.reason.trim(), note: input.note ?? null },
      });
      if (toUser) await tx.ticketAssignment.create({ data: { ticketId: t.id, userId: toUser.id, departmentId: toDept.id, assignedById: u.id, mode: 'transfer' } });
      if (input.note?.trim()) {
        await tx.internalNote.create({ data: { organizationId: t.organizationId, ticketId: t.id, authorId: u.id, body: `[Transferência] ${input.note.trim()}`, mentions: toUser ? [toUser.id] : [] } });
      }
      await this.messaging.systemEvent(
        tx,
        t,
        `Transferido por ${u.displayName}: ${fromDept?.name ?? 'sem departamento'}${fromUser ? ` (${fromUser.displayName})` : ''} → ${toDept.name}${toUser ? ` (${toUser.displayName})` : ''}. Motivo: ${input.reason.trim()}`,
        { event: 'transfer', fromDepartmentId: t.currentDepartmentId, toDepartmentId: toDept.id, toUserId: toUser?.id },
      );
      let fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
      fresh = await this.state.setStatus(tx, fresh, toUser ? 'awaiting_agent' : 'awaiting_distribution', u.id, `Transferência: ${input.reason.trim()}`);
      // prazo de resolução e data de abertura são preservados (spec §8)
      await this.sla.apply(tx, t.id, { keepDue: true });
      await this.audit.fromCtx(ctx, 'ticket.transfer', 'ticket', t.id, { from: { dept: t.currentDepartmentId, user: t.assigneeId }, to: { dept: toDept.id, user: toUser?.id ?? null }, reason: input.reason }, tx);
      return fresh;
    });

    const settings = await this.org.settings(u.organizationId);
    if (settings.transferMessageEnabled) {
      await this.messaging.sendAuto(t.id, 'transfer', { agent: toUser, departmentId: toDept.id });
    }
    await this.notifications.notify({
      organizationId: u.organizationId,
      userIds: toUser ? [toUser.id] : await this.notifications.supervisorsOf(toDept.id),
      type: 'ticket.transferred',
      title: `Protocolo ${t.protocol} transferido para ${toUser ? 'você' : toDept.name}`,
      body: input.reason,
      ticketId: t.id,
    });
    // o antigo responsável perde a escrita imediatamente (a API passa a responder 403)
    this.rt.ticket(after, 'ticket.transferred', [t.assigneeId ? `user:${t.assigneeId}` : null, t.currentDepartmentId ? `dept:${t.currentDepartmentId}` : null]);
    if (!toUser) await this.routing.distribute(t.id);
    return this.prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
  }

  async changeStatus(ctx: Ctx, id: string, status: TicketStatus, reason?: string | null, scheduledFor?: Date | null) {
    const u = ctx.user;
    const t = await this.access.ticketForManage(u, id);
    if (status === 'closed' || status === 'cancelled') return this.close(ctx, id, { reason: reason || STATUS_LABELS[status], sendClosingMessage: status === 'closed', sendSurvey: status === 'closed', cancel: status === 'cancelled' });
    if (status === 'scheduled' && !scheduledFor) throw badRequest('Informe a data do agendamento.');
    const after = await this.prisma.$transaction(async (tx) => {
      const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
      const r = await this.state.setStatus(tx, fresh, status, u.id, reason, status === 'scheduled' ? { scheduledFor } : {});
      await this.messaging.systemEvent(tx, t, `${u.displayName} alterou o status para "${STATUS_LABELS[status]}"${reason ? `: ${reason}` : ''}.`, { event: 'status', status });
      return r;
    });
    await this.audit.fromCtx(ctx, 'ticket.status', 'ticket', t.id, { from: t.status, to: status, reason });
    this.rt.ticket(after);
    return after;
  }

  async close(ctx: Ctx, id: string, input: { reason: string; sendClosingMessage?: boolean; sendSurvey?: boolean; cancel?: boolean }) {
    const u = ctx.user;
    const t = await this.access.ticketForManage(u, id);
    if (['closed', 'cancelled'].includes(t.status)) throw conflict('Protocolo já encerrado.');
    if (!input.reason?.trim()) throw badRequest('Informe o motivo do encerramento.');
    const target: TicketStatus = input.cancel ? 'cancelled' : 'closed';
    const settings = await this.org.settings(u.organizationId);
    const after = await this.prisma.$transaction(async (tx) => {
      let fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
      if (fresh.status === 'new' || fresh.status === 'transfer_pending') fresh = await this.state.setStatus(tx, fresh, 'awaiting_distribution', u.id, 'Encerramento');
      fresh = await this.state.setStatus(tx, fresh, target, u.id, input.reason.trim(), { closeReason: input.reason.trim(), closedById: u.id, unreadCount: 0 });
      await tx.conversation.updateMany({ where: { currentTicketId: t.id }, data: { currentTicketId: null } });
      await this.messaging.systemEvent(tx, t, `Protocolo ${target === 'closed' ? 'encerrado' : 'cancelado'} por ${u.displayName}. Motivo: ${input.reason.trim()}`, { event: target });
      await this.audit.fromCtx(ctx, `ticket.${target}`, 'ticket', t.id, { reason: input.reason }, tx);
      return fresh;
    });
    const assignee = after.assigneeId ? await this.prisma.user.findUnique({ where: { id: after.assigneeId } }) : null;
    if (target === 'closed' && (input.sendClosingMessage ?? settings.closingMessageEnabled)) {
      await this.messaging.sendAuto(t.id, 'closing', { agent: assignee });
    }
    if (target === 'closed' && (input.sendSurvey ?? settings.surveyEnabled)) await this.sendSurvey(after);
    this.rt.ticket(after, 'ticket.updated');
    if (after.currentDepartmentId) await this.routing.redistributeWaiting(after.organizationId, [after.currentDepartmentId]);
    return after;
  }

  async sendSurvey(t: Ticket) {
    const msg = await this.messaging.sendAuto(t.id, 'survey_request');
    if (!msg) return;
    await this.prisma.satisfactionSurvey.upsert({
      where: { ticketId: t.id },
      create: { organizationId: t.organizationId, ticketId: t.id, departmentId: t.currentDepartmentId, userId: t.assigneeId },
      update: {},
    });
    await this.prisma.conversation.update({ where: { id: t.conversationId }, data: { botState: { step: 'survey', ticketId: t.id, at: Date.now() } } });
  }

  async reopen(ctx: Ctx, id: string, reason: string) {
    const u = ctx.user;
    const t = await this.access.ticketFor(u, id);
    if (!this.access.supervises(u, t.currentDepartmentId) && t.assigneeId !== u.id) throw forbidden();
    if (t.status !== 'resolved' && t.status !== 'closed') throw conflict('Somente protocolos resolvidos ou encerrados podem ser reabertos.');
    const after = await this.prisma.$transaction(async (tx) => {
      const conv = await tx.conversation.findUniqueOrThrow({ where: { id: t.conversationId } });
      const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
      // "encerrado" é definitivo na máquina de estados; a reabertura manual pelo supervisor é registrada explicitamente
      const r = await tx.ticket.updateMany({ where: { id: t.id, version: fresh.version }, data: { status: 'reopened', closedAt: null, resolvedAt: null, closeReason: null, version: { increment: 1 } } });
      if (!r.count) throw conflict('O protocolo foi alterado por outra pessoa.');
      await tx.ticketStatusHistory.create({ data: { ticketId: t.id, fromStatus: fresh.status, toStatus: 'reopened', changedById: u.id, reason } });
      if (!conv.currentTicketId) await tx.conversation.update({ where: { id: conv.id }, data: { currentTicketId: t.id } });
      await this.messaging.systemEvent(tx, t, `Protocolo reaberto por ${u.displayName}. Motivo: ${reason}`, { event: 'reopened' });
      return tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
    });
    await this.audit.fromCtx(ctx, 'ticket.reopen', 'ticket', t.id, { reason });
    this.rt.ticket(after);
    return after;
  }

  async update(ctx: Ctx, id: string, input: { subject?: string | null; requestType?: string | null; priority?: TicketPriority; companyId?: string | null; tagIds?: string[] }) {
    const u = ctx.user;
    const t = await this.access.ticketForManage(u, id);
    if (input.companyId) {
      const link = await this.prisma.contactCompany.findUnique({ where: { contactId_companyId: { contactId: t.contactId, companyId: input.companyId } } });
      if (!link) throw badRequest('A empresa não está vinculada a este cliente.');
    }
    if (input.tagIds) {
      const n = await this.prisma.tag.count({ where: { id: { in: input.tagIds }, organizationId: u.organizationId } });
      if (n !== input.tagIds.length) throw badRequest('Etiqueta inválida.');
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.ticket.update({
        where: { id: t.id },
        data: {
          subject: input.subject === undefined ? undefined : input.subject,
          requestType: input.requestType === undefined ? undefined : input.requestType,
          priority: input.priority,
          companyId: input.companyId === undefined ? undefined : input.companyId,
          tags: input.tagIds ? { set: input.tagIds.map((id) => ({ id })) } : undefined,
          version: { increment: 1 },
        },
      });
      if (input.priority && input.priority !== t.priority) {
        await this.messaging.systemEvent(tx, t, `${u.displayName} alterou a prioridade: ${PRIORITY_LABELS[t.priority]} → ${PRIORITY_LABELS[input.priority]}.`, { event: 'priority' });
        await this.sla.apply(tx, t.id);
      } else if (input.requestType !== undefined && input.requestType !== t.requestType) {
        await this.sla.apply(tx, t.id);
      }
      return r;
    });
    await this.audit.fromCtx(ctx, 'ticket.update', 'ticket', t.id, input);
    this.rt.ticket(after);
    return after;
  }

  async setFavorite(u: AuthUser, id: string, fav: boolean) {
    const t = await this.access.ticketFor(u, id);
    if (fav) await this.prisma.ticketFavorite.upsert({ where: { userId_ticketId: { userId: u.id, ticketId: t.id } }, create: { userId: u.id, ticketId: t.id }, update: {} });
    else await this.prisma.ticketFavorite.deleteMany({ where: { userId: u.id, ticketId: t.id } });
    return { favorite: fav };
  }

  async markRead(u: AuthUser, id: string) {
    const t = await this.access.ticketFor(u, id);
    if (t.unreadCount && (t.assigneeId === u.id || !t.assigneeId || this.access.supervises(u, t.currentDepartmentId))) {
      await this.prisma.ticket.update({ where: { id: t.id }, data: { unreadCount: 0 } });
      this.rt.ticket(t, 'ticket.read');
    }
    return { ok: true };
  }

  async makeCurrent(ctx: Ctx, id: string) {
    const t = await this.access.ticketForManage(ctx.user, id);
    if (!(ACTIVE_STATUSES as readonly string[]).includes(t.status)) throw conflict('Somente protocolos ativos podem receber as próximas mensagens do cliente.');
    await this.prisma.conversation.update({ where: { id: t.conversationId }, data: { currentTicketId: t.id } });
    await this.audit.fromCtx(ctx, 'ticket.make_current', 'ticket', t.id);
    this.rt.ticket(t);
    return { ok: true };
  }
}
