import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthUser, Ctx, CurrentUser, Perms, RequestCtx } from '../../common/auth';
import { forbidden, notFound } from '../../common/errors';
import { zp } from '../../common/zod';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { OrgService } from '../org/org.service';

const DeptB = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().toUpperCase().min(2).max(10),
  description: z.string().max(500).nullish(),
  distributionMode: z.enum(['manual', 'auto_department', 'round_robin', 'least_active', 'availability', 'portfolio', 'specialty']).default('least_active'),
  businessHoursId: z.string().uuid().nullish(),
  isDefault: z.boolean().optional(),
  isDirectorate: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  active: z.boolean().optional(),
});

@ApiTags('departments')
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly org: OrgService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.prisma.department.findMany({
      where: { organizationId: u.organizationId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { members: { select: { userId: true, isSupervisor: true, specialties: true, user: { select: { displayName: true, status: true, active: true } } } } },
    });
  }

  @Post()
  @Perms('department.manage')
  async create(@RequestCtx() ctx: Ctx, @Body(zp(DeptB)) b: z.infer<typeof DeptB>) {
    const d = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.department.updateMany({ where: { organizationId: ctx.user.organizationId }, data: { isDefault: false } });
      return tx.department.create({ data: { ...b, organizationId: ctx.user.organizationId } });
    });
    this.org.invalidate(ctx.user.organizationId);
    await this.audit.fromCtx(ctx, 'department.create', 'department', d.id, b);
    return d;
  }

  @Patch(':id')
  @Perms('department.manage')
  async update(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(DeptB.partial())) b: Partial<z.infer<typeof DeptB>>) {
    const cur = await this.prisma.department.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!cur) throw notFound('Departamento');
    const d = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.department.updateMany({ where: { organizationId: ctx.user.organizationId, id: { not: id } }, data: { isDefault: false } });
      return tx.department.update({ where: { id }, data: b });
    });
    this.org.invalidate(ctx.user.organizationId);
    await this.audit.fromCtx(ctx, 'department.update', 'department', id, b);
    return d;
  }

  /** Membros (atendentes / supervisores / especialidades). Supervisores gerenciam o próprio departamento. */
  @Put(':id/members')
  async members(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.array(z.object({ userId: z.string().uuid(), isSupervisor: z.boolean().default(false), specialties: z.array(z.string().max(60)).max(20).default([]) })).max(500))) b: { userId: string; isSupervisor: boolean; specialties: string[] }[]) {
    const u = ctx.user;
    const cur = await this.prisma.department.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!cur) throw notFound('Departamento');
    const canManage = u.permissions.has('department.manage');
    if (!canManage && !u.supervisedDepartmentIds.includes(id)) throw forbidden();
    if (!canManage && b.some((m) => m.isSupervisor)) {
      const existing = await this.prisma.departmentUser.findMany({ where: { departmentId: id, isSupervisor: true } });
      const before = new Set(existing.map((e) => e.userId));
      if (b.some((m) => m.isSupervisor && !before.has(m.userId))) throw forbidden('Somente o administrador pode nomear supervisores.');
    }
    const n = await this.prisma.user.count({ where: { id: { in: b.map((m) => m.userId) }, organizationId: u.organizationId } });
    if (n !== new Set(b.map((m) => m.userId)).size) throw notFound('Usuário');
    await this.prisma.$transaction([
      this.prisma.departmentUser.deleteMany({ where: { departmentId: id } }),
      this.prisma.departmentUser.createMany({ data: b.map((m) => ({ ...m, departmentId: id })) }),
    ]);
    await this.audit.fromCtx(ctx, 'department.members', 'department', id, b);
    return { ok: true };
  }
}
