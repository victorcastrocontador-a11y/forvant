import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../common/auth';
import { forbidden } from '../../common/errors';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../common/defaults';
import { PrismaService } from '../../infra/prisma.service';
import { OrgService } from '../org/org.service';

export interface ReportFilters {
  from: Date;
  to: Date;
  departmentId?: string;
  userId?: string;
  companyId?: string;
  contactId?: string;
}

const ACTIVE = Prisma.sql`('new','awaiting_distribution','awaiting_agent','in_progress','awaiting_customer','awaiting_internal','transfer_pending','scheduled','reopened')`;
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService, private readonly org: OrgService) {}

  /** Departamentos visíveis no dashboard: todos (admin/auditor) ou os supervisionados. */
  scopeDepartments(u: AuthUser): string[] | null {
    if (u.permissions.has('ticket.read_all') || u.permissions.has('ticket.manage_all')) return null;
    const d = u.supervisedDepartmentIds.length ? u.supervisedDepartmentIds : [];
    if (!d.length) throw forbidden('O dashboard está disponível para supervisores dos departamentos.');
    return d;
  }

  private where(u: AuthUser, f: ReportFilters, alias = 't', withPeriod = true) {
    const a = Prisma.raw(alias);
    const parts: Prisma.Sql[] = [Prisma.sql`${a}.organization_id = ${u.organizationId}::uuid`];
    if (withPeriod) parts.push(Prisma.sql`${a}.opened_at >= ${f.from} AND ${a}.opened_at < ${f.to}`);
    const scope = this.scopeDepartments(u);
    if (scope) parts.push(Prisma.sql`${a}.current_department_id IN (${Prisma.join(scope.map((d) => Prisma.sql`${d}::uuid`))})`);
    if (f.departmentId) parts.push(Prisma.sql`${a}.current_department_id = ${f.departmentId}::uuid`);
    if (f.userId) parts.push(Prisma.sql`${a}.assignee_id = ${f.userId}::uuid`);
    if (f.companyId) parts.push(Prisma.sql`${a}.company_id = ${f.companyId}::uuid`);
    if (f.contactId) parts.push(Prisma.sql`${a}.contact_id = ${f.contactId}::uuid`);
    return Prisma.join(parts, ' AND ');
  }

  async dashboard(u: AuthUser, f: ReportFilters) {
    const tz = (await this.org.org(u.organizationId)).timezone;
    const w = this.where(u, f);
    const snap = this.where(u, f, 't', false);
    const [summary] = await this.prisma.$queryRaw<any[]>`
      SELECT
        count(*) AS total,
        count(*) FILTER (WHERE t.status IN ${ACTIVE}) AS open,
        count(*) FILTER (WHERE t.status IN ('closed','resolved')) AS closed,
        count(*) FILTER (WHERE t.status = 'cancelled') AS cancelled,
        avg(extract(epoch FROM (t.first_human_response_at - t.opened_at)) / 60) FILTER (WHERE t.first_human_response_at IS NOT NULL) AS avg_first_response_min,
        avg(extract(epoch FROM (coalesce(t.resolved_at, t.closed_at) - t.opened_at)) / 60) FILTER (WHERE t.status IN ('closed','resolved')) AS avg_resolution_min,
        count(*) FILTER (WHERE t.status IN ('closed','resolved') AND t.due_at IS NOT NULL) AS sla_measured,
        count(*) FILTER (WHERE t.status IN ('closed','resolved') AND t.due_at IS NOT NULL AND coalesce(t.resolved_at, t.closed_at) <= t.due_at) AS sla_met,
        avg(t.rating) AS avg_rating,
        count(t.rating) AS ratings
      FROM tickets t WHERE ${w}`;
    const [now] = await this.prisma.$queryRaw<any[]>`
      SELECT
        count(*) FILTER (WHERE t.status IN ('new','awaiting_distribution','awaiting_agent','reopened')) AS waiting,
        count(*) FILTER (WHERE t.status IN ${ACTIVE} AND t.sla_breached_at IS NOT NULL) AS overdue,
        count(*) FILTER (WHERE t.status IN ${ACTIVE} AND t.sla_warned_at IS NOT NULL AND t.sla_breached_at IS NULL) AS near_due,
        count(*) FILTER (WHERE t.status IN ${ACTIVE}) AS active
      FROM tickets t WHERE ${snap}`;
    const [transfers] = await this.prisma.$queryRaw<any[]>`
      SELECT count(*) AS n FROM ticket_transfers tt JOIN tickets t ON t.id = tt.ticket_id
      WHERE ${this.where(u, f, 't', false)} AND tt.created_at >= ${f.from} AND tt.created_at < ${f.to}`;
    const scope = this.scopeDepartments(u);
    const online = await this.prisma.user.count({
      where: {
        organizationId: u.organizationId,
        active: true,
        status: 'online',
        ...(scope || f.departmentId ? { departments: { some: { departmentId: { in: f.departmentId ? [f.departmentId] : scope! } } } } : {}),
      },
    });
    const byDepartment = await this.prisma.$queryRaw<any[]>`
      SELECT t.current_department_id AS id, d.name,
        count(*) AS total,
        count(*) FILTER (WHERE t.status IN ${ACTIVE}) AS open,
        count(*) FILTER (WHERE t.status IN ('closed','resolved')) AS closed,
        count(*) FILTER (WHERE t.sla_breached_at IS NOT NULL) AS overdue,
        avg(extract(epoch FROM (t.first_human_response_at - t.opened_at)) / 60) AS avg_first_response_min
      FROM tickets t LEFT JOIN departments d ON d.id = t.current_department_id
      WHERE ${w} GROUP BY t.current_department_id, d.name ORDER BY total DESC`;
    const byUser = await this.prisma.$queryRaw<any[]>`
      SELECT t.assignee_id AS id, u.display_name AS name,
        count(*) AS total,
        count(*) FILTER (WHERE t.status IN ${ACTIVE}) AS open,
        count(*) FILTER (WHERE t.status IN ('closed','resolved')) AS closed,
        avg(extract(epoch FROM (t.first_human_response_at - t.opened_at)) / 60) AS avg_first_response_min,
        avg(extract(epoch FROM (coalesce(t.resolved_at, t.closed_at) - t.opened_at)) / 60) FILTER (WHERE t.status IN ('closed','resolved')) AS avg_resolution_min,
        avg(t.rating) AS avg_rating
      FROM tickets t JOIN users u ON u.id = t.assignee_id
      WHERE ${w} GROUP BY t.assignee_id, u.display_name ORDER BY total DESC LIMIT 100`;
    const heatmap = await this.prisma.$queryRaw<any[]>`
      SELECT extract(dow FROM t.opened_at AT TIME ZONE ${tz}) AS dow, extract(hour FROM t.opened_at AT TIME ZONE ${tz}) AS hour, count(*) AS n
      FROM tickets t WHERE ${w} GROUP BY 1, 2`;
    const daily = await this.prisma.$queryRaw<any[]>`
      SELECT to_char(t.opened_at AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, count(*) AS opened,
        count(*) FILTER (WHERE t.status IN ('closed','resolved')) AS closed
      FROM tickets t WHERE ${w} GROUP BY 1 ORDER BY 1`;
    const ratings = await this.prisma.$queryRaw<any[]>`SELECT t.rating AS score, count(*) AS n FROM tickets t WHERE ${w} AND t.rating IS NOT NULL GROUP BY 1 ORDER BY 1`;

    const slaMeasured = Number(summary.sla_measured);
    return {
      period: { from: f.from, to: f.to },
      totals: {
        total: Number(summary.total),
        open: Number(summary.open),
        closed: Number(summary.closed),
        cancelled: Number(summary.cancelled),
        waiting: Number(now.waiting),
        overdue: Number(now.overdue),
        nearDue: Number(now.near_due),
        active: Number(now.active),
        transfers: Number(transfers.n),
        onlineAgents: online,
        avgFirstResponseMin: n(summary.avg_first_response_min),
        avgResolutionMin: n(summary.avg_resolution_min),
        slaCompliance: slaMeasured ? Number(summary.sla_met) / slaMeasured : null,
        satisfaction: n(summary.avg_rating),
        ratings: Number(summary.ratings),
      },
      byDepartment: byDepartment.map((r) => ({ id: r.id, name: r.name ?? 'Sem departamento', total: Number(r.total), open: Number(r.open), closed: Number(r.closed), overdue: Number(r.overdue), avgFirstResponseMin: n(r.avg_first_response_min) })),
      byUser: byUser.map((r) => ({ id: r.id, name: r.name, total: Number(r.total), open: Number(r.open), closed: Number(r.closed), avgFirstResponseMin: n(r.avg_first_response_min), avgResolutionMin: n(r.avg_resolution_min), satisfaction: n(r.avg_rating) })),
      heatmap: heatmap.map((r) => ({ dow: Number(r.dow), hour: Number(r.hour), n: Number(r.n) })),
      daily: daily.map((r) => ({ day: r.day, opened: Number(r.opened), closed: Number(r.closed) })),
      ratings: ratings.map((r) => ({ score: Number(r.score), n: Number(r.n) })),
    };
  }

  /** Linhas do relatório de protocolos (exportação). */
  async ticketRows(u: AuthUser, f: ReportFilters) {
    const scope = this.scopeDepartments(u);
    const tz = (await this.org.org(u.organizationId)).timezone;
    const where: Prisma.TicketWhereInput = {
      organizationId: u.organizationId,
      openedAt: { gte: f.from, lt: f.to },
      ...(scope ? { currentDepartmentId: { in: scope } } : {}),
      ...(f.departmentId ? { currentDepartmentId: f.departmentId } : {}),
      ...(f.userId ? { assigneeId: f.userId } : {}),
      ...(f.companyId ? { companyId: f.companyId } : {}),
      ...(f.contactId ? { contactId: f.contactId } : {}),
    };
    const rows = await this.prisma.ticket.findMany({
      where,
      include: { contact: { select: { name: true } }, company: { select: { legalName: true, cnpj: true } }, assignee: { select: { displayName: true } }, _count: { select: { transfers: true } } },
      orderBy: { openedAt: 'asc' },
      take: 50_000,
    });
    const deps = await this.org.departments(u.organizationId);
    const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(d) : '');
    const mins = (a: Date | null, b: Date | null) => (a && b ? Math.round((b.getTime() - a.getTime()) / 60000) : '');
    return rows.map((t) => ({
      Protocolo: t.protocol,
      Abertura: fmt(t.openedAt),
      Cliente: t.contact.name,
      Empresa: t.company?.legalName ?? '',
      CNPJ: t.company?.cnpj ?? '',
      Assunto: t.subject ?? '',
      Departamento: deps.find((d) => d.id === t.currentDepartmentId)?.name ?? '',
      Responsável: t.assignee?.displayName ?? '',
      Status: STATUS_LABELS[t.status],
      Prioridade: PRIORITY_LABELS[t.priority],
      'Primeira resposta (min)': mins(t.openedAt, t.firstHumanResponseAt),
      'Resolução (min)': mins(t.openedAt, t.resolvedAt ?? t.closedAt),
      Prazo: fmt(t.dueAt),
      'SLA vencido': t.slaBreachedAt ? 'Sim' : 'Não',
      Transferências: t._count.transfers,
      Avaliação: t.rating ?? '',
      Encerramento: fmt(t.closedAt),
      'Motivo do encerramento': t.closeReason ?? '',
    }));
  }
}
