import { PrismaClient } from '@prisma/client';
import { DEFAULT_INTERVALS } from '../../common/calendar';
import { DEFAULT_DEPARTMENTS, DEFAULT_ORG_SETTINGS } from '../../common/defaults';
import { hashPassword, temporaryPassword } from '../../common/password';
import { ALL_PERMISSIONS, DEFAULT_ROLES } from '../../common/permissions';

export interface BootstrapInput {
  name: string;
  slug: string;
  adminEmail: string;
  adminName: string;
  adminPassword?: string;
  timezone?: string;
}

/**
 * Cria uma organização com papéis padrão, os 9 departamentos iniciais, expediente padrão e o primeiro administrador.
 * Idempotente quanto a papéis e departamentos. Não cria dados de demonstração.
 */
export async function bootstrapOrganization(prisma: PrismaClient, input: BootstrapInput) {
  const org = await prisma.organization.upsert({
    where: { slug: input.slug },
    create: { name: input.name, slug: input.slug, timezone: input.timezone ?? 'America/Sao_Paulo', settings: DEFAULT_ORG_SETTINGS as object },
    update: {},
  });
  for (const r of DEFAULT_ROLES) {
    await prisma.role.upsert({
      where: { organizationId_key: { organizationId: org.id, key: r.key } },
      create: { organizationId: org.id, key: r.key, name: r.name, permissions: r.permissions, system: true },
      update: r.key === 'admin' ? { permissions: ALL_PERMISSIONS } : {},
    });
  }
  let bh = await prisma.businessHours.findFirst({ where: { organizationId: org.id, isDefault: true } });
  bh ??= await prisma.businessHours.create({ data: { organizationId: org.id, name: 'Expediente padrão', isDefault: true, intervals: DEFAULT_INTERVALS as object[] } });
  for (const [i, d] of DEFAULT_DEPARTMENTS.entries()) {
    await prisma.department.upsert({
      where: { organizationId_code: { organizationId: org.id, code: d.code } },
      create: { organizationId: org.id, code: d.code, name: d.name, isDefault: !!d.isDefault, isDirectorate: !!d.isDirectorate, sortOrder: i, businessHoursId: bh.id },
      update: {},
    });
  }
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { organizationId_key: { organizationId: org.id, key: 'admin' } } });
  const directorate = await prisma.department.findFirst({ where: { organizationId: org.id, code: 'DIR' } });
  const existing = await prisma.user.findUnique({ where: { email: input.adminEmail.toLowerCase() } });
  let password: string | null = null;
  if (!existing) {
    password = input.adminPassword ?? temporaryPassword();
    await prisma.user.create({
      data: {
        organizationId: org.id,
        fullName: input.adminName,
        displayName: input.adminName.split(' ')[0],
        email: input.adminEmail.toLowerCase(),
        roleId: adminRole.id,
        passwordHash: await hashPassword(password),
        mustChangePassword: !input.adminPassword,
        primaryDepartmentId: directorate?.id,
        departments: directorate ? { create: { departmentId: directorate.id, isSupervisor: true } } : undefined,
      },
    });
  }
  return { org, adminPassword: password };
}
