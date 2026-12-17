import { Injectable, Logger } from '@nestjs/common';
import { Prisma, SlaPolicy, Ticket, TicketStatus } from '@prisma/client';
import { addBusinessMinutes, businessMinutesBetween, Calendar } from '../../common/calendar';
import { ACTIVE_STATUSES } from '../../common/defaults';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { RealtimeService } from '../../infra/realtime.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrgService } from '../org/org.service';

/** Prazos de primeira resposta e resolução, com tempo útil e suspensão (SOFTWARE_DESIGN.md §10). */
@Injectable()
export class SlaService {
  private readonly log = new Logger('SLA');
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly notifications: NotificationsService,
    private readonly rt: RealtimeService,
  ) {}

  /** Política mais específica: departamento + tipo + prioridade → … → geral. */
  async policyFor(t: Pick<Ticket, 'organizationId' | 'currentDepartmentId' | 'requestType' | 'priority'>, db: Tx | PrismaService = this.prisma) {
    const policies = await db.slaPolicy.findMany({ where: { organizationId: t.organizationId, active: true } });
    const score = (p: SlaPolicy) => {
      if (p.departmentId && p.departmentId !== t.currentDepartmentId) return -1;
      if (p.requestType && p.requestType !== t.requestType) return -1;
      if (p.priority && p.priority !== t.priority) return -1;
      return (p.departmentId ? 4 : 0) + (p.requestType ? 2 : 0) + (p.priority ? 1 : 0);
    };
    let best: SlaPolicy | null = null;
    let bestScore = -1;
    for (const p of policies) {
      const s = score(p);
      if (s > bestScore) {
        best = p;
        bestScore = s;
      }
    }
    return best;
  }

  private calendarFor(cal: Calendar, p: SlaPolicy): Calendar {
    return p.businessHoursOnly ? cal : { ...cal, intervals: [] };
  }

  /**
   * (Re)calcula os prazos do protocolo. keepDue preserva o prazo de resolução já definido
   * (transferências preservam o prazo — especificação §8).
   */
  async apply(tx: Tx, ticketId: string, opts: { keepDue?: boolean } = {}) {
    const t = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    const p = await this.policyFor(t, tx);
    if (!p) {
      if (!opts.keepDue) await tx.ticket.update({ where: { id: t.id }, data: { slaPolicyId: null, firstResponseDueAt: null, dueAt: null } });
      return;
    }
    const cal = this.calendarFor(await this.org.calendar(t.organizationId, t.currentDepartmentId), p);
    const data: Prisma.TicketUpdateInput = { slaPolicyId: p.id };
    if (!t.firstHumanResponseAt) data.firstResponseDueAt = addBusinessMinutes(t.openedAt, p.firstResponseMinutes, cal);
    if (!opts.keepDue || !t.dueAt) {
      let due = addBusinessMinutes(t.openedAt, p.resolutionMinutes, cal);
      // tempo suspenso até aqui não conta
      if (t.slaPausedSince) due = addBusinessMinutes(due, businessMinutesBetween(t.slaPausedSince, new Date(), cal), cal);
      data.dueAt = due;
      data.slaBreachedAt = null;
      data.slaWarnedAt = null;
    }
    await tx.ticket.update({ where: { id: t.id }, data });
  }

  /** Chamado em toda mudança de status: suspende ou retoma a contagem. */
  async onStatusChange(tx: Tx, t: Ticket, to: TicketStatus) {
    const p = t.slaPolicyId ? await tx.slaPolicy.findUnique({ where: { id: t.slaPolicyId } }) : null;
    if (!p) return;
    const pausing = p.pauseStatuses.includes(to);
    if (pausing && !t.slaPausedSince) {
      await tx.ticket.update({ where: { id: t.id }, data: { slaPausedSince: new Date() } });
    } else if (!pausing && t.slaPausedSince) {
      const cal = this.calendarFor(await this.org.calendar(t.organizationId, t.currentDepartmentId), p);
      const paused = businessMinutesBetween(t.slaPausedSince, new Date(), cal);
      await tx.ticket.update({
        where: { id: t.id },
        data: { slaPausedSince: null, dueAt: t.dueAt ? addBusinessMinutes(t.dueAt, paused, cal) : null },
      });
    }
  }

  /** Varredura periódica: avisa próximos do vencimento e marca vencidos. */
  async scan(now = new Date()) {
    const tickets = await this.prisma.ticket.findMany({
      where: {
        status: { in: [...ACTIVE_STATUSES] },
        slaPausedSince: null,
        OR: [
          { dueAt: { not: null }, slaBreachedAt: null },
          { firstResponseDueAt: { lte: now }, firstHumanResponseAt: null, firstResponseBreached: false },
        ],
      },
      take: 2000,
    });
    let warned = 0;
    let breached = 0;
    for (const t of tickets) {
      const settings = await this.org.settings(t.organizationId);
      const recipients = [t.assigneeId, ...(await this.notifications.supervisorsOf(t.currentDepartmentId))].filter(Boolean) as string[];
      if (!t.firstHumanResponseAt && t.firstResponseDueAt && t.firstResponseDueAt <= now && !t.firstResponseBreached) {
        await this.prisma.ticket.update({ where: { id: t.id }, data: { firstResponseBreached: true } });
        await this.notifications.notify({ organizationId: t.organizationId, userIds: recipients, type: 'sla.first_response_breached', title: `Primeira resposta vencida — ${t.protocol}`, ticketId: t.id });
      }
      if (!t.dueAt || t.slaBreachedAt) continue;
      if (t.dueAt <= now) {
        breached++;
        await this.prisma.ticket.update({ where: { id: t.id }, data: { slaBreachedAt: now } });
        await this.notifications.notify({ organizationId: t.organizationId, userIds: recipients, type: 'sla.breached', title: `Prazo vencido — ${t.protocol}`, ticketId: t.id });
        this.rt.ticket(t, 'sla.breached');
      } else if (!t.slaWarnedAt) {
        const total = t.dueAt.getTime() - t.openedAt.getTime();
        const elapsed = now.getTime() - t.openedAt.getTime();
        if (total > 0 && elapsed / total >= settings.slaWarnPercent / 100) {
          warned++;
          await this.prisma.ticket.update({ where: { id: t.id }, data: { slaWarnedAt: now } });
          await this.notifications.notify({ organizationId: t.organizationId, userIds: recipients, type: 'sla.warning', title: `Prazo próximo do vencimento — ${t.protocol}`, ticketId: t.id });
          this.rt.ticket(t, 'sla.warning');
        }
      }
    }
    if (warned || breached) this.log.log(`SLA: ${warned} aviso(s), ${breached} vencido(s)`);
    return { warned, breached };
  }
}
