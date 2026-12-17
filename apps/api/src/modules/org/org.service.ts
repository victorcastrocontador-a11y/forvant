import { Injectable } from '@nestjs/common';
import type { Department, Organization } from '@prisma/client';
import { BusinessInterval, Calendar, dateOnly, DEFAULT_INTERVALS } from '../../common/calendar';
import { DEFAULT_AUTO_MESSAGES, orgSettings, OrgSettings } from '../../common/defaults';
import { PrismaService } from '../../infra/prisma.service';

/** Acesso a dados da organização com cache curto (configurações mudam raramente). */
@Injectable()
export class OrgService {
  private cache = new Map<string, { at: number; org: Organization; departments: Department[] }>();
  private readonly ttl = 10_000;

  constructor(private readonly prisma: PrismaService) {}

  invalidate(orgId?: string) {
    if (orgId) this.cache.delete(orgId);
    else this.cache.clear();
  }

  private async load(orgId: string) {
    const c = this.cache.get(orgId);
    if (c && Date.now() - c.at < this.ttl) return c;
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const departments = await this.prisma.department.findMany({ where: { organizationId: orgId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
    const v = { at: Date.now(), org, departments };
    this.cache.set(orgId, v);
    return v;
  }

  async org(orgId: string) {
    return (await this.load(orgId)).org;
  }
  async settings(orgId: string): Promise<OrgSettings> {
    return orgSettings((await this.load(orgId)).org.settings);
  }
  async departments(orgId: string) {
    return (await this.load(orgId)).departments;
  }
  async department(orgId: string, id: string | null | undefined) {
    if (!id) return null;
    return (await this.departments(orgId)).find((d) => d.id === id) ?? null;
  }
  async defaultDepartment(orgId: string) {
    const deps = (await this.departments(orgId)).filter((d) => d.active);
    return deps.find((d) => d.isDefault) ?? deps[0] ?? null;
  }

  async autoMessage(orgId: string, key: string): Promise<string | null> {
    const row = await this.prisma.autoMessage.findUnique({ where: { organizationId_key: { organizationId: orgId, key } } });
    if (row) return row.active ? row.body : null;
    return DEFAULT_AUTO_MESSAGES[key]?.body ?? null;
  }

  /** Calendário (expediente + feriados) do departamento, ou o padrão da organização. */
  async calendar(orgId: string, departmentId?: string | null): Promise<Calendar> {
    const org = await this.org(orgId);
    const dept = await this.department(orgId, departmentId);
    let bh = dept?.businessHoursId ? await this.prisma.businessHours.findUnique({ where: { id: dept.businessHoursId } }) : null;
    bh ??= await this.prisma.businessHours.findFirst({ where: { organizationId: orgId, isDefault: true } });
    const intervals = (bh?.intervals as unknown as BusinessInterval[] | undefined) ?? DEFAULT_INTERVALS;
    const holidays = await this.prisma.holiday.findMany({
      where: {
        organizationId: orgId,
        OR: [{ departmentId: null }, ...(departmentId ? [{ departmentId }] : [])],
        dateEnd: { gte: new Date(Date.now() - 2 * 86400_000) },
      },
      orderBy: { dateStart: 'asc' },
    });
    return {
      tz: org.timezone,
      intervals,
      holidays: holidays.map((h) => ({ dateStart: dateOnly(h.dateStart), dateEnd: dateOnly(h.dateEnd), message: h.message, kind: h.kind })),
    } as Calendar;
  }
}
