import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { AuthUser, Ctx, CurrentUser, Perms, RequestCtx } from '../../common/auth';
import { forbidden, notFound } from '../../common/errors';
import { zp } from '../../common/zod';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { ReportsService } from './reports.service';

const Filters = z.object({
  from: z.coerce.date().default(() => new Date(Date.now() - 30 * 86400_000)),
  to: z.coerce.date().default(() => new Date(Date.now() + 60_000)),
  departmentId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
});

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita injeção de fórmulas
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

@ApiTags('reports')
@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService, private readonly audit: AuditService, private readonly prisma: PrismaService) {}

  @Get('dashboard')
  @Perms('report.view')
  dashboard(@CurrentUser() u: AuthUser, @Query(zp(Filters)) f: z.infer<typeof Filters>) {
    return this.reports.dashboard(u, f);
  }

  /** Exportação respeitando permissões; auditada. */
  @Get('reports/tickets.:format')
  @Perms('report.export')
  async export(@RequestCtx() ctx: Ctx, @Param('format') format: string, @Query(zp(Filters)) f: z.infer<typeof Filters>, @Res() res: Response) {
    if (!['csv', 'xlsx', 'pdf'].includes(format)) throw notFound('Formato');
    const rows = await this.reports.ticketRows(ctx.user, f);
    await this.audit.fromCtx(ctx, 'report.export', 'report', 'tickets', { format, filters: f, rows: rows.length });
    const name = `atendimentos-${f.from.toISOString().slice(0, 10)}-a-${f.to.toISOString().slice(0, 10)}`;
    const headers = rows[0] ? Object.keys(rows[0]) : ['Protocolo'];
    res.setHeader('Cache-Control', 'no-store');
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
      res.write('\uFEFF' + headers.join(';') + '\n');
      for (const r of rows) res.write(headers.map((h) => csvCell((r as any)[h])).join(';') + '\n');
      return res.end();
    }
    if (format === 'xlsx') {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'FORVANT Atendimento';
      const ws = wb.addWorksheet('Atendimentos');
      ws.columns = headers.map((h) => ({ header: h, key: h, width: Math.min(40, Math.max(12, h.length + 4)) }));
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E8A5C' } };
      rows.forEach((r) => ws.addRow(r));
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
      await wb.xlsx.write(res);
      return res.end();
    }
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
    doc.pipe(res);
    doc.fillColor('#0E8A5C').fontSize(16).text('FORVANT Atendimento — Relatório de atendimentos');
    doc.fillColor('#3F4D47').fontSize(9).text(`Período: ${f.from.toLocaleDateString('pt-BR')} a ${f.to.toLocaleDateString('pt-BR')} · ${rows.length} protocolo(s) · gerado por ${ctx.user.displayName} em ${new Date().toLocaleString('pt-BR')}`);
    doc.moveDown();
    const cols = ['Protocolo', 'Abertura', 'Cliente', 'Departamento', 'Responsável', 'Status', 'Prioridade', 'SLA vencido', 'Avaliação'];
    const widths = [120, 80, 130, 120, 100, 100, 55, 50, 45];
    const drawRow = (vals: string[], bold = false) => {
      const y = doc.y;
      let x = 32;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5).fillColor('#10201A');
      vals.forEach((v, i) => {
        doc.text(v, x, y, { width: widths[i] - 4, height: 20, ellipsis: true });
        x += widths[i];
      });
      doc.y = y + 14;
      if (doc.y > doc.page.height - 40) doc.addPage();
    };
    drawRow(cols, true);
    for (const r of rows.slice(0, 5000)) drawRow(cols.map((c) => String((r as any)[c] ?? '')));
    if (rows.length > 5000) doc.text(`… ${rows.length - 5000} linha(s) omitida(s) no PDF. Use Excel ou CSV para a lista completa.`);
    doc.end();
  }

  // ------------------------------------------------------------ avaliações
  @Get('surveys')
  @Perms('survey.manage')
  async surveys(@CurrentUser() u: AuthUser, @Query(zp(Filters)) f: z.infer<typeof Filters>) {
    const scope = this.reports.scopeDepartments(u);
    return this.prisma.satisfactionSurvey.findMany({
      where: {
        organizationId: u.organizationId,
        sentAt: { gte: f.from, lt: f.to },
        ...(scope ? { departmentId: { in: scope } } : {}),
        ...(f.departmentId ? { departmentId: f.departmentId } : {}),
        ...(f.userId ? { userId: f.userId } : {}),
      },
      include: { ticket: { select: { protocol: true, contact: { select: { name: true } }, assignee: { select: { displayName: true } } } } },
      orderBy: { sentAt: 'desc' },
      take: 500,
    });
  }

  @Patch('surveys/:id')
  @Perms('survey.manage')
  async followUp(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ followUpNote: z.string().trim().min(1).max(2000) }))) b: { followUpNote: string }) {
    const s = await this.prisma.satisfactionSurvey.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!s) throw notFound('Avaliação');
    const scope = this.reports.scopeDepartments(ctx.user);
    if (scope && (!s.departmentId || !scope.includes(s.departmentId))) throw forbidden();
    await this.prisma.satisfactionSurvey.update({ where: { id }, data: { followUpNote: b.followUpNote, followUpById: ctx.user.id, followUpAt: new Date() } });
    await this.audit.fromCtx(ctx, 'survey.follow_up', 'survey', id);
    return { ok: true };
  }

  // ------------------------------------------------------------ auditoria
  @Get('audit-logs')
  @Perms('audit.read')
  async auditLogs(@CurrentUser() u: AuthUser, @Query(zp(z.object({ entityType: z.string().max(50).optional(), entityId: z.string().max(80).optional(), actorId: z.string().uuid().optional(), action: z.string().max(80).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), before: z.coerce.number().optional() }))) q: any) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        organizationId: u.organizationId,
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.entityId ? { entityId: q.entityId } : {}),
        ...(q.actorId ? { actorUserId: q.actorId } : {}),
        ...(q.action ? { action: { startsWith: q.action } } : {}),
        ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } } : {}),
        ...(q.before ? { id: { lt: BigInt(q.before) } } : {}),
      },
      orderBy: { id: 'desc' },
      take: 200,
    });
    const actors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorUserId).filter(Boolean) as string[])] } }, select: { id: true, displayName: true } });
    return rows.map((r) => ({ ...r, id: r.id.toString(), actorName: actors.find((a) => a.id === r.actorUserId)?.displayName ?? null }));
  }

  /** Verificação da cadeia de hash (integridade da trilha). */
  @Get('audit-logs/verify')
  @Perms('audit.read')
  async verify(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.auditLog.findMany({ where: { organizationId: u.organizationId }, orderBy: { id: 'asc' }, select: { id: true, prevHash: true, hash: true } });
    let prev: string | null = null;
    for (const r of rows) {
      if (r.prevHash !== prev) return { ok: false, brokenAt: r.id.toString(), checked: rows.length };
      prev = r.hash;
    }
    return { ok: true, checked: rows.length };
  }

  // ------------------------------------------------------------ notificações
  @Get('notifications')
  notifications(@CurrentUser() u: AuthUser) {
    return Promise.all([
      this.prisma.notification.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.notification.count({ where: { userId: u.id, readAt: null } }),
    ]).then(([items, unread]) => ({ items, unread }));
  }

  @Post('notifications/read')
  async readNotifications(@CurrentUser() u: AuthUser, @Body(zp(z.object({ ids: z.array(z.string().uuid()).max(200).optional() }))) b: { ids?: string[] }) {
    await this.prisma.notification.updateMany({ where: { userId: u.id, readAt: null, ...(b.ids ? { id: { in: b.ids } } : {}) }, data: { readAt: new Date() } });
    return { ok: true };
  }
}
