import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuthUser, Ctx, CurrentUser, Perms, RequestCtx } from '../../common/auth';
import { DEFAULT_AUTO_MESSAGES, orgSettings } from '../../common/defaults';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { render, TEMPLATE_VARIABLES } from '../../common/template';
import { zp } from '../../common/zod';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { AccessService } from '../tickets/access.service';
import { MessagingService } from '../tickets/messaging.service';
import { OrgService } from '../org/org.service';

const Interval = z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) });
const OrgPatch = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  timezone: z.string().max(60).optional(),
  protocolPrefix: z.string().trim().toUpperCase().regex(/^[A-Z]{2,6}$/).optional(),
  branding: z.object({ primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), logoUrl: z.string().max(500).optional(), productName: z.string().max(80).optional() }).optional(),
  settings: z
    .object({
      signatureMode: z.enum(['every_message', 'first_message', 'first_and_after_transfer', 'none']),
      signatureFormat: z.string().max(200),
      reopenWindowHours: z.number().int().min(0).max(720),
      surveyEnabled: z.boolean(),
      introOnAssign: z.boolean(),
      closingMessageEnabled: z.boolean(),
      transferMessageEnabled: z.boolean(),
      mfaRequiredRoles: z.array(z.string()).max(20),
      slaWarnPercent: z.number().int().min(10).max(99),
      surveyCommentMinutes: z.number().int().min(1).max(1440),
      retention: z.object({ messagesDays: z.number().int().min(30), webhookEventsDays: z.number().int().min(1), sessionsDays: z.number().int().min(1) }),
    })
    .partial()
    .optional(),
});
const SlaB = z.object({
  name: z.string().trim().min(2).max(100),
  departmentId: z.string().uuid().nullish(),
  requestType: z.string().max(100).nullish(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).nullish(),
  firstResponseMinutes: z.number().int().min(1).max(525600),
  resolutionMinutes: z.number().int().min(1).max(525600),
  businessHoursOnly: z.boolean().default(true),
  pauseStatuses: z.array(z.enum(['awaiting_customer', 'scheduled', 'awaiting_internal'])).default(['awaiting_customer', 'scheduled']),
  active: z.boolean().default(true),
});
const QuickB = z.object({
  departmentId: z.string().uuid().nullish(),
  shortcut: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,30}$/, 'Use letras, números, - ou _'),
  title: z.string().trim().min(2).max(100),
  body: z.string().trim().min(1).max(4096),
});
const HolidayB = z.object({
  name: z.string().trim().min(2).max(100),
  kind: z.enum(['holiday', 'collective_vacation', 'recess']).default('holiday'),
  dateStart: z.coerce.date(),
  dateEnd: z.coerce.date(),
  departmentId: z.string().uuid().nullish(),
  message: z.string().max(2000).nullish(),
});

@ApiTags('settings')
@Controller()
export class SettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly org: OrgService,
    private readonly messaging: MessagingService,
    private readonly access: AccessService,
  ) {}

  // ------------------------------------------------------------ organização
  @Get('organization')
  async getOrg(@CurrentUser() u: AuthUser) {
    const o = await this.prisma.organization.findUniqueOrThrow({ where: { id: u.organizationId } });
    return { ...o, settings: orgSettings(o.settings) };
  }

  @Patch('organization')
  @Perms('settings.manage')
  async patchOrg(@RequestCtx() ctx: Ctx, @Body(zp(OrgPatch)) b: z.infer<typeof OrgPatch>) {
    const cur = await this.prisma.organization.findUniqueOrThrow({ where: { id: ctx.user.organizationId } });
    if (b.timezone) {
      try {
        new Intl.DateTimeFormat('pt-BR', { timeZone: b.timezone });
      } catch {
        throw badRequest('Fuso horário inválido.');
      }
    }
    const settings = b.settings ? { ...orgSettings(cur.settings), ...b.settings } : undefined;
    const branding = b.branding ? { ...(cur.branding as object), ...b.branding } : undefined;
    await this.prisma.organization.update({
      where: { id: cur.id },
      data: { name: b.name, timezone: b.timezone, protocolPrefix: b.protocolPrefix, settings: settings as Prisma.InputJsonValue, branding: branding as Prisma.InputJsonValue },
    });
    this.org.invalidate(cur.id);
    await this.audit.fromCtx(ctx, 'organization.update', 'organization', cur.id, b);
    return this.getOrg(ctx.user);
  }

  // ------------------------------------------------------------ mensagens automáticas
  @Get('auto-messages')
  async autoMessages(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.autoMessage.findMany({ where: { organizationId: u.organizationId } });
    return {
      variables: TEMPLATE_VARIABLES,
      items: Object.entries(DEFAULT_AUTO_MESSAGES).map(([key, d]) => {
        const r = rows.find((x) => x.key === key);
        return { key, label: d.label, body: r?.body ?? d.body, active: r?.active ?? true, default: d.body, customized: !!r };
      }),
    };
  }

  @Put('auto-messages/:key')
  @Perms('settings.manage')
  async putAuto(@RequestCtx() ctx: Ctx, @Param('key') key: string, @Body(zp(z.object({ body: z.string().trim().min(1).max(4096), active: z.boolean().default(true) }))) b: { body: string; active: boolean }) {
    if (!DEFAULT_AUTO_MESSAGES[key]) throw notFound('Mensagem automática');
    await this.prisma.autoMessage.upsert({
      where: { organizationId_key: { organizationId: ctx.user.organizationId, key } },
      create: { organizationId: ctx.user.organizationId, key, body: b.body, active: b.active },
      update: { body: b.body, active: b.active },
    });
    await this.audit.fromCtx(ctx, 'auto_message.update', 'auto_message', key, b);
    return { ok: true };
  }

  @Delete('auto-messages/:key')
  @Perms('settings.manage')
  async resetAuto(@RequestCtx() ctx: Ctx, @Param('key') key: string) {
    await this.prisma.autoMessage.deleteMany({ where: { organizationId: ctx.user.organizationId, key } });
    await this.audit.fromCtx(ctx, 'auto_message.reset', 'auto_message', key);
    return { ok: true };
  }

  @Post('auto-messages/preview')
  async preview(@CurrentUser() u: AuthUser, @Body(zp(z.object({ body: z.string().max(4096) }))) b: { body: string }) {
    const org = await this.org.org(u.organizationId);
    return render(b.body, {
      cliente: { nome: 'Ana Souza', primeiro_nome: 'Ana', telefone: '+5511999990000' },
      empresa: { nome: 'Empresa Exemplo', razao_social: 'Empresa Exemplo Ltda', nome_fantasia: 'Empresa Exemplo', cnpj: '00.000.000/0001-00' },
      atendente: { nome: u.displayName, departamento: 'Departamento Fiscal' },
      departamento: 'Departamento Fiscal',
      protocolo: `${org.protocolPrefix}-20261217-000001`,
      data: '17/12/2026',
      hora: '14:30',
      prazo: '19/12/2026 18:00',
      organizacao: { nome: org.name },
    });
  }

  // ------------------------------------------------------------ horários e feriados
  @Get('business-hours')
  businessHours(@CurrentUser() u: AuthUser) {
    return this.prisma.businessHours.findMany({ where: { organizationId: u.organizationId }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  }

  @Post('business-hours')
  @Perms('settings.manage')
  async createBh(@RequestCtx() ctx: Ctx, @Body(zp(z.object({ name: z.string().trim().min(2).max(100), isDefault: z.boolean().default(false), intervals: z.array(Interval).max(50) }))) b: { name: string; isDefault: boolean; intervals: z.infer<typeof Interval>[] }) {
    const r = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.businessHours.updateMany({ where: { organizationId: ctx.user.organizationId }, data: { isDefault: false } });
      return tx.businessHours.create({ data: { organizationId: ctx.user.organizationId, name: b.name, isDefault: b.isDefault, intervals: b.intervals } });
    });
    await this.audit.fromCtx(ctx, 'business_hours.create', 'business_hours', r.id, b);
    return r;
  }

  @Patch('business-hours/:id')
  @Perms('settings.manage')
  async updateBh(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ name: z.string().trim().min(2).max(100).optional(), isDefault: z.boolean().optional(), intervals: z.array(Interval).max(50).optional() }))) b: { name?: string; isDefault?: boolean; intervals?: z.infer<typeof Interval>[] }) {
    const cur = await this.prisma.businessHours.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!cur) throw notFound('Expediente');
    const r = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.businessHours.updateMany({ where: { organizationId: ctx.user.organizationId, id: { not: id } }, data: { isDefault: false } });
      return tx.businessHours.update({ where: { id }, data: b });
    });
    await this.audit.fromCtx(ctx, 'business_hours.update', 'business_hours', id, b);
    return r;
  }

  @Get('holidays')
  holidays(@CurrentUser() u: AuthUser) {
    return this.prisma.holiday.findMany({ where: { organizationId: u.organizationId }, orderBy: { dateStart: 'desc' } });
  }

  @Post('holidays')
  @Perms('settings.manage')
  async createHoliday(@RequestCtx() ctx: Ctx, @Body(zp(HolidayB)) b: z.infer<typeof HolidayB>) {
    if (b.dateEnd < b.dateStart) throw badRequest('A data final deve ser posterior à inicial.');
    const r = await this.prisma.holiday.create({ data: { ...b, organizationId: ctx.user.organizationId } });
    await this.audit.fromCtx(ctx, 'holiday.create', 'holiday', r.id, b);
    return r;
  }

  @Delete('holidays/:id')
  @Perms('settings.manage')
  async deleteHoliday(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.holiday.deleteMany({ where: { id, organizationId: ctx.user.organizationId } });
    await this.audit.fromCtx(ctx, 'holiday.delete', 'holiday', id);
    return { ok: true };
  }

  // ------------------------------------------------------------ SLA
  @Get('sla-policies')
  sla(@CurrentUser() u: AuthUser) {
    return this.prisma.slaPolicy.findMany({ where: { organizationId: u.organizationId }, orderBy: { name: 'asc' } });
  }

  @Post('sla-policies')
  @Perms('settings.manage')
  async createSla(@RequestCtx() ctx: Ctx, @Body(zp(SlaB)) b: z.infer<typeof SlaB>) {
    const r = await this.prisma.slaPolicy.create({ data: { ...b, organizationId: ctx.user.organizationId } });
    await this.audit.fromCtx(ctx, 'sla.create', 'sla_policy', r.id, b);
    return r;
  }

  @Patch('sla-policies/:id')
  @Perms('settings.manage')
  async updateSla(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(SlaB.partial())) b: Partial<z.infer<typeof SlaB>>) {
    const cur = await this.prisma.slaPolicy.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!cur) throw notFound('Política de SLA');
    const r = await this.prisma.slaPolicy.update({ where: { id }, data: b });
    await this.audit.fromCtx(ctx, 'sla.update', 'sla_policy', id, b);
    return r;
  }

  @Delete('sla-policies/:id')
  @Perms('settings.manage')
  async deleteSla(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.slaPolicy.updateMany({ where: { id, organizationId: ctx.user.organizationId }, data: { active: false } });
    await this.audit.fromCtx(ctx, 'sla.disable', 'sla_policy', id);
    return { ok: true };
  }

  // ------------------------------------------------------------ etiquetas
  @Get('tags')
  tags(@CurrentUser() u: AuthUser) {
    return this.prisma.tag.findMany({ where: { organizationId: u.organizationId }, orderBy: { name: 'asc' } });
  }

  @Post('tags')
  @Perms('tag.manage')
  async createTag(@RequestCtx() ctx: Ctx, @Body(zp(z.object({ name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0E8A5C') }))) b: { name: string; color: string }) {
    const r = await this.prisma.tag.create({ data: { ...b, organizationId: ctx.user.organizationId } });
    await this.audit.fromCtx(ctx, 'tag.create', 'tag', r.id, b);
    return r;
  }

  @Delete('tags/:id')
  @Perms('tag.manage')
  async deleteTag(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.tag.deleteMany({ where: { id, organizationId: ctx.user.organizationId } });
    await this.audit.fromCtx(ctx, 'tag.delete', 'tag', id);
    return { ok: true };
  }

  // ------------------------------------------------------------ respostas rápidas
  @Get('quick-replies')
  quick(@CurrentUser() u: AuthUser, @Query('departmentId') departmentId?: string) {
    const deptFilter: Prisma.QuickReplyWhereInput = u.permissions.has('ticket.read_all') || u.permissions.has('quickreply.manage')
      ? {}
      : { OR: [{ departmentId: null }, { departmentId: { in: u.departmentIds } }] };
    return this.prisma.quickReply.findMany({
      where: { organizationId: u.organizationId, ...deptFilter, ...(departmentId ? { OR: [{ departmentId: null }, { departmentId }] } : {}) },
      orderBy: { shortcut: 'asc' },
    });
  }

  private canManageQuick(u: AuthUser, departmentId?: string | null) {
    if (!u.permissions.has('quickreply.manage')) return false;
    if (u.permissions.has('settings.manage')) return true;
    return !!departmentId && u.supervisedDepartmentIds.includes(departmentId);
  }

  @Post('quick-replies')
  async createQuick(@RequestCtx() ctx: Ctx, @Body(zp(QuickB)) b: z.infer<typeof QuickB>) {
    if (!this.canManageQuick(ctx.user, b.departmentId)) throw forbidden();
    const r = await this.prisma.quickReply.create({ data: { ...b, organizationId: ctx.user.organizationId } });
    await this.audit.fromCtx(ctx, 'quick_reply.create', 'quick_reply', r.id);
    return r;
  }

  @Patch('quick-replies/:id')
  async updateQuick(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(QuickB.partial())) b: Partial<z.infer<typeof QuickB>>) {
    const cur = await this.prisma.quickReply.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!cur) throw notFound('Resposta rápida');
    if (!this.canManageQuick(ctx.user, cur.departmentId) || (b.departmentId !== undefined && !this.canManageQuick(ctx.user, b.departmentId))) throw forbidden();
    const r = await this.prisma.quickReply.update({ where: { id }, data: b });
    await this.audit.fromCtx(ctx, 'quick_reply.update', 'quick_reply', id);
    return r;
  }

  @Delete('quick-replies/:id')
  async deleteQuick(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.prisma.quickReply.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!cur) throw notFound('Resposta rápida');
    if (!this.canManageQuick(ctx.user, cur.departmentId)) throw forbidden();
    await this.prisma.quickReply.delete({ where: { id } });
    await this.audit.fromCtx(ctx, 'quick_reply.delete', 'quick_reply', id);
    return { ok: true };
  }

  /** Pré-visualização com as variáveis do protocolo (cliente, empresa, protocolo, prazo...). */
  @Post('quick-replies/:id/render')
  async renderQuick(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('ticketId', ParseUUIDPipe) ticketId: string) {
    const q = await this.prisma.quickReply.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!q) throw notFound('Resposta rápida');
    const t = await this.access.ticketFor(u, ticketId);
    return render(q.body, await this.messaging.vars(t.id, { displayName: u.displayName }));
  }
}
