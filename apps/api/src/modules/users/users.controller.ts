import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Prisma, UserStatus } from '@prisma/client';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { AuthUser, Ctx, CurrentUser, Perms, RequestCtx, SessionService } from '../../common/auth';
import { badRequest, conflict, notFound } from '../../common/errors';
import { hashPassword, temporaryPassword } from '../../common/password';
import { ALL_PERMISSIONS, PERMISSIONS } from '../../common/permissions';
import { zp } from '../../common/zod';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { RealtimeService } from '../../infra/realtime.service';
import { StorageService } from '../../infra/storage.service';
import { RoutingService } from '../tickets/routing.service';
import { WORKING_STATUSES } from '../../common/defaults';

const Schedule = z.array(z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) })).max(30).nullish();
const DeptLink = z.object({ departmentId: z.string().uuid(), isSupervisor: z.boolean().default(false), specialties: z.array(z.string().max(60)).max(20).default([]) });
const UserB = z.object({
  fullName: z.string().trim().min(3).max(150),
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(200),
  jobTitle: z.string().max(100).nullish(),
  roleId: z.string().uuid(),
  primaryDepartmentId: z.string().uuid().nullish(),
  departments: z.array(DeptLink).max(20).default([]),
  maxConcurrentTickets: z.number().int().min(1).max(200).default(10),
  signature: z.string().max(500).nullish(),
  workSchedule: Schedule,
});
const UserPatch = UserB.partial();
const STATUS = ['online', 'busy', 'away', 'break', 'offline', 'vacation'] as const;

const PUBLIC_SELECT = { id: true, displayName: true, fullName: true, jobTitle: true, status: true, active: true, primaryDepartmentId: true, avatarKey: true, departments: { select: { departmentId: true, isSupervisor: true } } } satisfies Prisma.UserSelect;

@ApiTags('users')
@Controller()
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly rt: RealtimeService,
    private readonly routing: RoutingService,
    private readonly storage: StorageService,
  ) {}

  /** Lista resumida (menções, transferências, filtros). Dados completos exigem user.manage. */
  @Get('users')
  async list(@CurrentUser() u: AuthUser) {
    if (u.permissions.has('user.manage')) {
      return this.prisma.user.findMany({
        where: { organizationId: u.organizationId },
        select: { ...PUBLIC_SELECT, email: true, roleId: true, role: { select: { key: true, name: true } }, maxConcurrentTickets: true, totpEnabled: true, lastLoginAt: true, signature: true, workSchedule: true, extraPermissions: true, deniedPermissions: true, departments: { select: { departmentId: true, isSupervisor: true, specialties: true } } },
        orderBy: [{ active: 'desc' }, { displayName: 'asc' }],
      });
    }
    return this.prisma.user.findMany({ where: { organizationId: u.organizationId, active: true }, select: PUBLIC_SELECT, orderBy: { displayName: 'asc' } });
  }

  @Post('users')
  @Perms('user.manage')
  async create(@RequestCtx() ctx: Ctx, @Body(zp(UserB)) b: z.infer<typeof UserB>) {
    await this.checkRefs(ctx.user.organizationId, b.roleId, b.departments.map((d) => d.departmentId));
    const temp = temporaryPassword();
    const user = await this.prisma.user.create({
      data: {
        organizationId: ctx.user.organizationId,
        fullName: b.fullName,
        displayName: b.displayName,
        email: b.email,
        jobTitle: b.jobTitle ?? null,
        roleId: b.roleId,
        primaryDepartmentId: b.primaryDepartmentId ?? b.departments[0]?.departmentId ?? null,
        maxConcurrentTickets: b.maxConcurrentTickets,
        signature: b.signature ?? null,
        workSchedule: (b.workSchedule ?? undefined) as Prisma.InputJsonValue | undefined,
        passwordHash: await hashPassword(temp),
        mustChangePassword: true,
        departments: { create: b.departments },
      },
    });
    await this.audit.fromCtx(ctx, 'user.create', 'user', user.id, { email: b.email, roleId: b.roleId });
    return { id: user.id, temporaryPassword: temp };
  }

  private async checkRefs(orgId: string, roleId?: string, deptIds: string[] = []) {
    if (roleId && !(await this.prisma.role.findFirst({ where: { id: roleId, organizationId: orgId } }))) throw badRequest('Perfil inválido.');
    if (deptIds.length && (await this.prisma.department.count({ where: { id: { in: deptIds }, organizationId: orgId } })) !== new Set(deptIds).size) throw badRequest('Departamento inválido.');
  }

  private async own(orgId: string, id: string) {
    const u = await this.prisma.user.findFirst({ where: { id, organizationId: orgId } });
    if (!u) throw notFound('Usuário');
    return u;
  }

  @Patch('users/:id')
  @Perms('user.manage')
  async update(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(UserPatch)) b: z.infer<typeof UserPatch>) {
    const before = await this.own(ctx.user.organizationId, id);
    await this.checkRefs(ctx.user.organizationId, b.roleId, b.departments?.map((d) => d.departmentId));
    if (id === ctx.user.id && b.roleId && b.roleId !== before.roleId) throw badRequest('Você não pode alterar o seu próprio perfil de acesso.');
    await this.prisma.$transaction(async (tx) => {
      const { departments, workSchedule, ...rest } = b;
      await tx.user.update({ where: { id }, data: { ...rest, ...(workSchedule !== undefined ? { workSchedule: (workSchedule ?? Prisma.DbNull) as Prisma.InputJsonValue } : {}) } });
      if (departments) {
        await tx.departmentUser.deleteMany({ where: { userId: id } });
        if (departments.length) await tx.departmentUser.createMany({ data: departments.map((d) => ({ ...d, userId: id })) });
      }
    });
    if (b.roleId && b.roleId !== before.roleId) await this.sessions.revokeAll(id);
    await this.audit.fromCtx(ctx, 'user.update', 'user', id, b);
    return { ok: true };
  }

  @Put('users/:id/permissions')
  @Perms('user.manage')
  async perms(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ extra: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])), denied: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])) }))) b: { extra: string[]; denied: string[] }) {
    await this.own(ctx.user.organizationId, id);
    await this.prisma.user.update({ where: { id }, data: { extraPermissions: b.extra, deniedPermissions: b.denied } });
    await this.audit.fromCtx(ctx, 'user.permissions', 'user', id, b);
    return { ok: true };
  }

  /** Desligamento: revoga acessos e devolve protocolos à fila (SECURITY.md §9). */
  @Post('users/:id/deactivate')
  @HttpCode(200)
  @Perms('user.manage')
  async deactivate(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    if (id === ctx.user.id) throw badRequest('Você não pode desativar a própria conta.');
    await this.own(ctx.user.organizationId, id);
    const tickets = await this.prisma.ticket.findMany({ where: { assigneeId: id, status: { in: [...WORKING_STATUSES] } } });
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { active: false, deactivatedAt: new Date(), status: 'offline', totpEnabled: false, totpSecretEnc: null, recoveryCodes: [] } });
      for (const t of tickets) {
        await tx.ticket.update({ where: { id: t.id }, data: { assigneeId: null, status: 'awaiting_distribution', version: { increment: 1 } } });
        await tx.ticketStatusHistory.create({ data: { ticketId: t.id, fromStatus: t.status, toStatus: 'awaiting_distribution', changedById: ctx.user.id, reason: 'Responsável desligado' } });
      }
    });
    await this.sessions.revokeAll(id);
    this.rt.user(id, 'session.revoked', {});
    await this.audit.fromCtx(ctx, 'user.deactivate', 'user', id, { returnedTickets: tickets.length });
    await this.routing.redistributeWaiting(ctx.user.organizationId);
    return { ok: true, returnedTickets: tickets.length };
  }

  @Post('users/:id/activate')
  @HttpCode(200)
  @Perms('user.manage')
  async activate(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.own(ctx.user.organizationId, id);
    await this.prisma.user.update({ where: { id }, data: { active: true, deactivatedAt: null } });
    await this.audit.fromCtx(ctx, 'user.activate', 'user', id);
    return { ok: true };
  }

  @Post('users/:id/reset-password')
  @HttpCode(200)
  @Perms('user.manage')
  async resetPw(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.own(ctx.user.organizationId, id);
    const temp = temporaryPassword();
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(temp), mustChangePassword: true, failedLogins: 0, lockedUntil: null } });
    await this.sessions.revokeAll(id);
    await this.audit.fromCtx(ctx, 'user.reset_password', 'user', id);
    return { temporaryPassword: temp };
  }

  @Post('users/:id/reset-2fa')
  @HttpCode(200)
  @Perms('user.manage')
  async reset2fa(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.own(ctx.user.organizationId, id);
    await this.prisma.user.update({ where: { id }, data: { totpEnabled: false, totpSecretEnc: null, recoveryCodes: [] } });
    await this.sessions.revokeAll(id);
    await this.audit.fromCtx(ctx, 'user.reset_2fa', 'user', id);
    return { ok: true };
  }

  @Post('users/:id/sessions/revoke')
  @HttpCode(200)
  @Perms('user.manage')
  async revokeAll(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.own(ctx.user.organizationId, id);
    await this.sessions.revokeAll(id);
    this.rt.user(id, 'session.revoked', {});
    await this.audit.fromCtx(ctx, 'user.sessions_revoked', 'user', id);
    return { ok: true };
  }

  @Get('users/:id/stats')
  @Perms('report.view')
  async stats(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.own(u.organizationId, id);
    const [active, closed, total] = await Promise.all([
      this.prisma.ticket.count({ where: { assigneeId: id, status: { in: [...WORKING_STATUSES] } } }),
      this.prisma.ticket.count({ where: { assigneeId: id, status: 'closed' } }),
      this.prisma.ticketAssignment.count({ where: { userId: id } }),
    ]);
    return { active, closed, assignments: total };
  }

  // ------------------------------------------------------------ perfil próprio

  @Put('me/status')
  async status(@RequestCtx() ctx: Ctx, @Body(zp(z.object({ status: z.enum(STATUS) }))) b: { status: UserStatus }) {
    await this.prisma.user.update({ where: { id: ctx.user.id }, data: { status: b.status, statusChangedAt: new Date() } });
    this.rt.emit([`org:${ctx.user.organizationId}:all`, ...ctx.user.departmentIds.map((d) => `dept:${d}`)], 'presence.changed', { userId: ctx.user.id, status: b.status });
    if (b.status === 'online') await this.routing.redistributeWaiting(ctx.user.organizationId, ctx.user.departmentIds);
    return { status: b.status };
  }

  @Get('me/profile')
  profile(@CurrentUser() u: AuthUser) {
    return this.prisma.user.findUnique({
      where: { id: u.id },
      select: { id: true, fullName: true, displayName: true, email: true, jobTitle: true, signature: true, status: true, totpEnabled: true, avatarKey: true, maxConcurrentTickets: true, primaryDepartmentId: true, recoveryCodes: true },
    }).then((r) => r && { ...r, recoveryCodes: undefined, recoveryCodesLeft: r.recoveryCodes.length });
  }

  @Patch('me/profile')
  async updateProfile(@RequestCtx() ctx: Ctx, @Body(zp(z.object({ displayName: z.string().trim().min(2).max(80).optional(), signature: z.string().max(500).nullish() }))) b: { displayName?: string; signature?: string | null }) {
    await this.prisma.user.update({ where: { id: ctx.user.id }, data: b });
    await this.audit.fromCtx(ctx, 'user.profile', 'user', ctx.user.id, b);
    return { ok: true };
  }

  @Post('me/avatar')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } }))
  async avatar(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.mimetype)) throw badRequest('Envie uma imagem JPG, PNG ou WEBP de até 2 MB.');
    const key = `org/${u.organizationId}/avatars/${u.id}-${Date.now()}`;
    await this.storage.put(key, file.buffer, file.mimetype);
    await this.prisma.user.update({ where: { id: u.id }, data: { avatarKey: `${key}|${file.mimetype}` } });
    return { ok: true };
  }

  @Get('users/:id/avatar')
  async getAvatar(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: u.organizationId }, select: { avatarKey: true } });
    if (!user?.avatarKey) throw notFound('Foto');
    const [key, mime] = user.avatarKey.split('|');
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    (await this.storage.get(key)).pipe(res);
  }

  // ------------------------------------------------------------ papéis e permissões

  @Get('permissions')
  permissions() {
    return Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description }));
  }

  @Get('roles')
  roles(@CurrentUser() u: AuthUser) {
    return this.prisma.role.findMany({ where: { organizationId: u.organizationId }, orderBy: [{ system: 'desc' }, { name: 'asc' }], include: { _count: { select: { users: true } } } });
  }

  @Post('roles')
  @Perms('user.manage')
  async createRole(@RequestCtx() ctx: Ctx, @Body(zp(z.object({ name: z.string().trim().min(2).max(60), permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])) }))) b: { name: string; permissions: string[] }) {
    const key = 'custom_' + b.name.toLowerCase().normalize('NFD').replace(/[^\w]+/g, '_').slice(0, 30) + '_' + Date.now().toString(36);
    const r = await this.prisma.role.create({ data: { organizationId: ctx.user.organizationId, key, name: b.name, permissions: b.permissions } });
    await this.audit.fromCtx(ctx, 'role.create', 'role', r.id, b);
    return r;
  }

  @Patch('roles/:id')
  @Perms('user.manage')
  async updateRole(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ name: z.string().trim().min(2).max(60).optional(), permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).optional() }))) b: { name?: string; permissions?: string[] }) {
    const role = await this.prisma.role.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!role) throw notFound('Perfil');
    if (role.key === 'admin' && b.permissions) throw conflict('O perfil Administrador sempre possui todas as permissões.');
    const r = await this.prisma.role.update({ where: { id }, data: b });
    await this.audit.fromCtx(ctx, 'role.update', 'role', id, { before: role.permissions, after: b.permissions });
    return r;
  }
}
