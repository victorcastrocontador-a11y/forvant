import { Injectable, Logger } from '@nestjs/common';
import { Ticket } from '@prisma/client';
import { isWithinBusinessHours, localParts } from '../../common/calendar';
import { WORKING_STATUSES } from '../../common/defaults';
import { badRequest, conflict } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { RealtimeService } from '../../infra/realtime.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrgService } from '../org/org.service';
import { MessagingService } from './messaging.service';
import { TicketStateService } from './ticket-state.service';

export interface Candidate {
  userId: string;
  active: number;
  max: number;
  status: string;
  statusChangedAt: Date;
  lastAssignedAt: Date | null;
  specialties: string[];
}

/** Escolha pura do atendente (testável sem banco). */
export function pickCandidate(mode: string, cands: Candidate[], opts: { lastUserId?: string | null; requestType?: string | null } = {}): string | null {
  let pool = cands.filter((c) => c.status === 'online' && c.active < c.max);
  if (!pool.length) return null;
  if (mode === 'specialty' && opts.requestType) {
    const spec = pool.filter((c) => c.specialties.includes(opts.requestType!));
    if (spec.length) pool = spec;
  }
  const byId = [...pool].sort((a, b) => a.userId.localeCompare(b.userId));
  switch (mode) {
    case 'round_robin': {
      const next = byId.find((c) => !opts.lastUserId || c.userId > opts.lastUserId);
      return (next ?? byId[0]).userId;
    }
    case 'availability': {
      // quem está ocioso há mais tempo (última atribuição mais antiga)
      const t = (c: Candidate) => (c.lastAssignedAt ?? new Date(0)).getTime();
      return [...byId].sort((a, b) => t(a) - t(b) || a.active - b.active)[0].userId;
    }
    default:
      // least_active, auto_department, portfolio (fallback), specialty (desempate)
      return [...byId].sort((a, b) => a.active - b.active || (a.lastAssignedAt?.getTime() ?? 0) - (b.lastAssignedAt?.getTime() ?? 0))[0].userId;
  }
}

@Injectable()
export class RoutingService {
  private readonly log = new Logger('Distribuição');

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly state: TicketStateService,
    private readonly messaging: MessagingService,
    private readonly rt: RealtimeService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private withinWorkSchedule(schedule: unknown, tz: string) {
    const s = schedule as { weekday: number; start: string; end: string }[] | null;
    if (!s || !Array.isArray(s) || !s.length) return true;
    return isWithinBusinessHours(new Date(), { tz, intervals: s, holidays: [] });
  }

  async candidates(departmentId: string, tz: string): Promise<Candidate[]> {
    const members = await this.prisma.departmentUser.findMany({
      where: { departmentId, user: { active: true } },
      include: { user: true },
    });
    const ids = members.map((m) => m.userId);
    if (!ids.length) return [];
    const counts = await this.prisma.ticket.groupBy({
      by: ['assigneeId'],
      where: { assigneeId: { in: ids }, status: { in: [...WORKING_STATUSES] } },
      _count: { _all: true },
    });
    const last = await this.prisma.ticketAssignment.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _max: { createdAt: true } });
    return members
      .filter((m) => this.withinWorkSchedule(m.user.workSchedule, tz))
      .map((m) => ({
        userId: m.userId,
        active: counts.find((c) => c.assigneeId === m.userId)?._count._all ?? 0,
        max: m.user.maxConcurrentTickets,
        status: m.user.status,
        statusChangedAt: m.user.statusChangedAt,
        lastAssignedAt: last.find((l) => l.userId === m.userId)?._max.createdAt ?? null,
        specialties: m.specialties,
      }));
  }

  /**
   * Atribui o protocolo a um atendente. Sem corrida: só atribui se o responsável ainda for o esperado.
   * mode: manual | claim | transfer | auto:<modo>
   */
  async assign(ticketId: string, userId: string, mode: string, by: string | null, opts: { expectedAssigneeId?: string | null; skipIntro?: boolean } = {}) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { departments: true } });
    const result = await this.prisma.$transaction(async (tx) => {
      const t = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId } });
      if (!user || !user.active || user.organizationId !== t.organizationId) throw badRequest('Atendente inválido.');
      if (['closed', 'cancelled'].includes(t.status)) throw conflict('Protocolo encerrado.');
      const expected = opts.expectedAssigneeId === undefined ? t.assigneeId : opts.expectedAssigneeId;
      const deptId = t.currentDepartmentId && user.departments.some((d) => d.departmentId === t.currentDepartmentId)
        ? t.currentDepartmentId
        : (user.primaryDepartmentId ?? user.departments[0]?.departmentId ?? t.currentDepartmentId);
      const r = await tx.ticket.updateMany({
        where: { id: t.id, assigneeId: expected, version: t.version },
        data: {
          assigneeId: userId,
          currentDepartmentId: deptId,
          initialAssigneeId: t.initialAssigneeId ?? userId,
          initialDepartmentId: t.initialDepartmentId ?? deptId,
          assignedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (!r.count) throw conflict('Este protocolo já foi assumido por outra pessoa.', 'already_assigned');
      await tx.ticketAssignment.create({ data: { ticketId: t.id, userId, departmentId: deptId, assignedById: by, mode } });
      let fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
      if (['new', 'awaiting_distribution', 'transfer_pending', 'reopened'].includes(fresh.status)) {
        fresh = await this.state.setStatus(tx, fresh, mode === 'claim' ? 'in_progress' : 'awaiting_agent', by, mode === 'claim' ? 'Assumido pelo atendente' : 'Atribuído');
      }
      await this.messaging.systemEvent(tx, fresh, `Atribuído a ${user.displayName}${mode.startsWith('auto') ? ' (distribuição automática)' : ''}.`, { event: 'assigned', userId, mode });
      return { before: t, after: fresh };
    });

    const settings = await this.org.settings(result.after.organizationId);
    if (settings.introOnAssign && !opts.skipIntro && result.before.assigneeId !== userId) {
      await this.messaging.sendAuto(ticketId, 'agent_intro', { agent: user! });
    }
    if (by !== userId) {
      await this.notifications.notify({
        organizationId: result.after.organizationId,
        userIds: [userId],
        type: 'ticket.assigned',
        title: `Novo atendimento atribuído — ${result.after.protocol}`,
        ticketId,
      });
    }
    await this.audit.log({ organizationId: result.after.organizationId, actorUserId: by, action: 'ticket.assign', entityType: 'ticket', entityId: ticketId, data: { userId, mode } });
    this.rt.ticket(result.after, 'ticket.assigned', [result.before.assigneeId ? `user:${result.before.assigneeId}` : null, result.before.currentDepartmentId ? `dept:${result.before.currentDepartmentId}` : null]);
    return result.after;
  }

  /** Tenta distribuir automaticamente conforme a regra do departamento. Retorna o usuário escolhido ou null. */
  async distribute(ticketId: string): Promise<string | null> {
    const t = await this.prisma.ticket.findUnique({ where: { id: ticketId }, include: { company: { include: { owners: true } } } });
    if (!t || t.assigneeId || !t.currentDepartmentId) return null;
    if (!['new', 'awaiting_distribution', 'reopened'].includes(t.status)) return null;
    const dept = await this.org.department(t.organizationId, t.currentDepartmentId);
    if (!dept) return null;
    const org = await this.org.org(t.organizationId);
    const cands = await this.candidates(dept.id, org.timezone);
    const eligible = (id: string | null | undefined) => {
      const c = id ? cands.find((x) => x.userId === id) : undefined;
      return c && c.status === 'online' && c.active < c.max ? c.userId : null;
    };

    // 1) responsável fixo do cliente no departamento (precedência sobre qualquer modo)
    const fixed = t.company?.owners.find((o) => o.departmentId === dept.id)?.userId;
    let chosen = eligible(fixed);
    let mode = 'fixed_owner';
    // 2) carteira de clientes
    if (!chosen && dept.distributionMode === 'portfolio') {
      chosen = eligible(t.company?.portfolioOwnerId);
      mode = 'portfolio';
    }
    if (!chosen) {
      if (dept.distributionMode === 'manual') return null;
      if (fixed && cands.some((c) => c.userId === fixed)) {
        // responsável fixo existe mas está indisponível: aguarda na fila para ele, salvo se ausente/férias
        const owner = cands.find((c) => c.userId === fixed)!;
        if (owner.status === 'online' || owner.status === 'busy') return null;
      }
      const state = await this.prisma.routingState.findUnique({ where: { departmentId: dept.id } });
      chosen = pickCandidate(dept.distributionMode, cands, { lastUserId: state?.lastUserId, requestType: t.requestType });
      mode = dept.distributionMode;
    }
    if (!chosen) {
      if (t.status === 'new') {
        await this.prisma.$transaction(async (tx) => {
          const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
          await this.state.setStatus(tx, fresh, 'awaiting_distribution', null, 'Sem atendente disponível');
        });
      }
      return null;
    }
    try {
      await this.assign(t.id, chosen, `auto:${mode}`, null, { expectedAssigneeId: null });
      await this.prisma.routingState.upsert({ where: { departmentId: dept.id }, create: { departmentId: dept.id, lastUserId: chosen }, update: { lastUserId: chosen } });
      return chosen;
    } catch (e) {
      this.log.warn(`Distribuição de ${t.protocol} falhou: ${(e as Error).message}`);
      return null;
    }
  }

  /** Redistribui protocolos em espera (agendado a cada minuto e quando alguém fica online). */
  async redistributeWaiting(organizationId?: string, departmentIds?: string[]) {
    const waiting = await this.prisma.ticket.findMany({
      where: {
        assigneeId: null,
        status: { in: ['awaiting_distribution', 'reopened'] },
        currentDepartmentId: departmentIds ? { in: departmentIds } : { not: null },
        ...(organizationId ? { organizationId } : {}),
      },
      orderBy: [{ priority: 'desc' }, { openedAt: 'asc' }],
      take: 200,
      select: { id: true },
    });
    let n = 0;
    for (const w of waiting) if (await this.distribute(w.id)) n++;
    return n;
  }

  /** Para relatórios de horário: hora local. */
  hourOf(date: Date, tz: string) {
    return Math.floor(localParts(date, tz).minutes / 60);
  }

  async ticketDeptName(t: Ticket) {
    return (await this.org.department(t.organizationId, t.currentDepartmentId))?.name ?? null;
  }
}
