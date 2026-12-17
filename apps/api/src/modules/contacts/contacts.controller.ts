import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { AuthUser, Ctx, CurrentUser, Perms, RequestCtx } from '../../common/auth';
import { badRequest, notFound } from '../../common/errors';
import { zp } from '../../common/zod';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { AccessService } from '../tickets/access.service';
import { isValidCnpj, isValidCpf, normalizePhone } from './validators';

const onlyDigits = (v?: string | null) => (v ? v.replace(/\D/g, '') : v);

const ContactB = z.object({
  name: z.string().trim().min(2).max(150),
  cpf: z.string().max(20).nullish().transform(onlyDigits).refine((v) => !v || isValidCpf(v), 'CPF inválido'),
  email: z.string().trim().toLowerCase().email().max(200).nullish().or(z.literal('').transform(() => null)),
  notes: z.string().max(5000).nullish(),
  phones: z.array(z.string().max(30)).max(10).default([]),
  tagIds: z.array(z.string().uuid()).max(30).optional(),
  marketingOptIn: z.boolean().optional(),
});
const CompanyB = z.object({
  cnpj: z.string().max(20).nullish().transform(onlyDigits).refine((v) => !v || isValidCnpj(v), 'CNPJ inválido'),
  legalName: z.string().trim().min(2).max(200),
  tradeName: z.string().max(200).nullish(),
  taxRegime: z.enum(['mei', 'simples_nacional', 'lucro_presumido', 'lucro_real', 'imune_isenta', 'outro']).nullish(),
  legalRepresentative: z.string().max(150).nullish(),
  email: z.string().trim().toLowerCase().email().max(200).nullish().or(z.literal('').transform(() => null)),
  phone: z.string().max(30).nullish(),
  responsibleDepartmentId: z.string().uuid().nullish(),
  portfolioOwnerId: z.string().uuid().nullish(),
  notes: z.string().max(5000).nullish(),
  tagIds: z.array(z.string().uuid()).max(30).optional(),
});
const LinkB = z.array(z.object({ contactId: z.string().uuid(), role: z.string().max(80).nullish(), verified: z.boolean().default(false), scopes: z.array(z.string().max(40)).max(10).default([]) })).max(100);

@ApiTags('clients')
@Controller()
export class ContactsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: AccessService) {}

  // ------------------------------------------------------------- pessoas

  @Get('contacts')
  @Perms('contact.read')
  async list(@CurrentUser() u: AuthUser, @Query(zp(z.object({ q: z.string().max(100).optional(), tagId: z.string().uuid().optional(), companyId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1) }))) q: { q?: string; tagId?: string; companyId?: string; page: number }) {
    const where: Prisma.ContactWhereInput = { organizationId: u.organizationId, deletedAt: null };
    if (q.q) {
      const d = q.q.replace(/\D/g, '');
      where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }, ...(d.length >= 3 ? [{ cpf: { contains: d } }, { phones: { some: { e164: { contains: d } } } }] : [])];
    }
    if (q.tagId) where.tags = { some: { id: q.tagId } };
    if (q.companyId) where.companies = { some: { companyId: q.companyId } };
    const [total, data] = await Promise.all([
      this.prisma.contact.count({ where }),
      this.prisma.contact.findMany({
        where,
        include: { phones: true, tags: true, companies: { include: { company: { select: { id: true, legalName: true, tradeName: true, cnpj: true } } } } },
        orderBy: { name: 'asc' },
        skip: (q.page - 1) * 50,
        take: 50,
      }),
    ]);
    return { total, page: q.page, data };
  }

  @Get('contacts/:id')
  @Perms('contact.read')
  async get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.contact.findFirst({
      where: { id, organizationId: u.organizationId, deletedAt: null },
      include: { phones: true, tags: true, companies: { include: { company: true } } },
    });
    if (!c) throw notFound('Cliente');
    const tickets = await this.prisma.ticket.findMany({
      where: { AND: [await this.access.scope(u), { contactId: id }] },
      select: { id: true, protocol: true, status: true, subject: true, openedAt: true, closedAt: true, currentDepartmentId: true, assignee: { select: { displayName: true } } },
      orderBy: { openedAt: 'desc' },
      take: 100,
    });
    return { ...c, tickets };
  }

  private async savePhones(tx: Prisma.TransactionClient, orgId: string, contactId: string, phones: string[]) {
    const norm = [...new Set(phones.map(normalizePhone).filter(Boolean) as string[])];
    for (const p of norm) {
      const other = await tx.contactPhone.findUnique({ where: { organizationId_e164: { organizationId: orgId, e164: p } } });
      if (other && other.contactId !== contactId) throw badRequest(`O telefone ${p} já pertence a outro cliente.`);
    }
    await tx.contactPhone.deleteMany({ where: { contactId, e164: { notIn: norm } } });
    for (const [i, p] of norm.entries()) {
      await tx.contactPhone.upsert({
        where: { organizationId_e164: { organizationId: orgId, e164: p } },
        create: { organizationId: orgId, contactId, e164: p, isPrimary: i === 0 },
        update: { isPrimary: i === 0 },
      });
    }
  }

  @Post('contacts')
  @Perms('contact.write')
  async create(@RequestCtx() ctx: Ctx, @Body(zp(ContactB)) b: z.infer<typeof ContactB>) {
    const orgId = ctx.user.organizationId;
    const c = await this.prisma.$transaction(async (tx) => {
      const c = await tx.contact.create({
        data: {
          organizationId: orgId, name: b.name, cpf: b.cpf || null, email: b.email ?? null, notes: b.notes ?? null,
          marketingOptIn: b.marketingOptIn ?? false, optInAt: b.marketingOptIn ? new Date() : null,
          tags: b.tagIds ? { connect: b.tagIds.map((id) => ({ id })) } : undefined,
        },
      });
      await this.savePhones(tx, orgId, c.id, b.phones);
      return c;
    });
    await this.audit.fromCtx(ctx, 'contact.create', 'contact', c.id);
    return c;
  }

  @Patch('contacts/:id')
  @Perms('contact.write')
  async update(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(ContactB.partial())) b: Partial<z.infer<typeof ContactB>>) {
    const orgId = ctx.user.organizationId;
    const cur = await this.prisma.contact.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
    if (!cur) throw notFound('Cliente');
    await this.prisma.$transaction(async (tx) => {
      const { phones, tagIds, marketingOptIn, ...rest } = b;
      await tx.contact.update({
        where: { id },
        data: {
          ...rest,
          ...(marketingOptIn !== undefined ? { marketingOptIn, optInAt: marketingOptIn ? (cur.optInAt ?? new Date()) : null } : {}),
          tags: tagIds ? { set: tagIds.map((t) => ({ id: t })) } : undefined,
        },
      });
      if (phones) await this.savePhones(tx, orgId, id, phones);
    });
    await this.audit.fromCtx(ctx, 'contact.update', 'contact', id, { fields: Object.keys(b) });
    return { ok: true };
  }

  @Delete('contacts/:id')
  @Perms('contact.delete')
  async remove(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.prisma.contact.findFirst({ where: { id, organizationId: ctx.user.organizationId, deletedAt: null } });
    if (!cur) throw notFound('Cliente');
    // LGPD: exclusão = anonimização do cadastro. Protocolos e mensagens seguem a política de retenção.
    await this.prisma.$transaction([
      this.prisma.contactPhone.deleteMany({ where: { contactId: id } }),
      this.prisma.contactCompany.deleteMany({ where: { contactId: id } }),
      this.prisma.contact.update({
        where: { id },
        data: { name: 'Contato excluído', cpf: null, email: null, notes: null, marketingOptIn: false, optInAt: null, deletedAt: new Date(), tags: { set: [] } },
      }),
    ]);
    await this.audit.fromCtx(ctx, 'contact.delete', 'contact', id);
    return { ok: true };
  }

  /** Importação CSV: nome;telefone;email;cpf;cnpj;razao_social */
  @Post('contacts/import')
  @Perms('contact.import')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  async import(@RequestCtx() ctx: Ctx, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw badRequest('Envie um arquivo CSV.');
    const orgId = ctx.user.organizationId;
    const text = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) throw badRequest('Arquivo vazio.');
    const sep = (lines[0].match(/;/g)?.length ?? 0) >= (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    const header = lines[0].split(sep).map((h) => h.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
    const col = (names: string[]) => header.findIndex((h) => names.includes(h));
    const iName = col(['nome', 'name']);
    const iPhone = col(['telefone', 'celular', 'whatsapp', 'phone']);
    const iEmail = col(['email', 'e-mail']);
    const iCpf = col(['cpf']);
    const iCnpj = col(['cnpj']);
    const iLegal = col(['razao_social', 'razao social', 'empresa', 'company']);
    if (iName < 0 || iPhone < 0) throw badRequest('O CSV precisa das colunas "nome" e "telefone".');
    let created = 0, updated = 0, skipped = 0;
    const errors: string[] = [];
    for (const [n, line] of lines.slice(1).entries()) {
      const cells = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      const name = cells[iName];
      const phone = normalizePhone(cells[iPhone]);
      if (!name || !phone) { skipped++; errors.push(`Linha ${n + 2}: nome ou telefone inválido`); continue; }
      try {
        await this.prisma.$transaction(async (tx) => {
          const existing = await tx.contactPhone.findUnique({ where: { organizationId_e164: { organizationId: orgId, e164: phone } } });
          const cpf = iCpf >= 0 ? onlyDigits(cells[iCpf]) : null;
          const email = iEmail >= 0 && cells[iEmail]?.includes('@') ? cells[iEmail].toLowerCase() : null;
          let contactId: string;
          if (existing) {
            await tx.contact.update({ where: { id: existing.contactId }, data: { name, ...(email ? { email } : {}), ...(cpf && isValidCpf(cpf) ? { cpf } : {}) } });
            contactId = existing.contactId;
            updated++;
          } else {
            const c = await tx.contact.create({ data: { organizationId: orgId, name, email, cpf: cpf && isValidCpf(cpf) ? cpf : null, phones: { create: { organizationId: orgId, e164: phone } } } });
            contactId = c.id;
            created++;
          }
          const cnpj = iCnpj >= 0 ? onlyDigits(cells[iCnpj]) : null;
          if (cnpj && isValidCnpj(cnpj)) {
            let co = await tx.company.findFirst({ where: { organizationId: orgId, cnpj, deletedAt: null } });
            co ??= await tx.company.create({ data: { organizationId: orgId, cnpj, legalName: (iLegal >= 0 && cells[iLegal]) || name } });
            await tx.contactCompany.upsert({ where: { contactId_companyId: { contactId, companyId: co.id } }, create: { contactId, companyId: co.id }, update: {} });
          }
        });
      } catch (e) {
        skipped++;
        errors.push(`Linha ${n + 2}: ${(e as Error).message.slice(0, 100)}`);
      }
    }
    await this.audit.fromCtx(ctx, 'contact.import', 'contact', null, { created, updated, skipped });
    return { created, updated, skipped, errors: errors.slice(0, 50) };
  }

  // ------------------------------------------------------------- empresas

  @Get('companies')
  @Perms('contact.read')
  async companies(@CurrentUser() u: AuthUser, @Query(zp(z.object({ q: z.string().max(100).optional(), page: z.coerce.number().int().min(1).default(1) }))) q: { q?: string; page: number }) {
    const where: Prisma.CompanyWhereInput = { organizationId: u.organizationId, deletedAt: null };
    if (q.q) {
      const d = q.q.replace(/\D/g, '');
      where.OR = [{ legalName: { contains: q.q, mode: 'insensitive' } }, { tradeName: { contains: q.q, mode: 'insensitive' } }, ...(d.length >= 3 ? [{ cnpj: { contains: d } }] : [])];
    }
    const [total, data] = await Promise.all([
      this.prisma.company.count({ where }),
      this.prisma.company.findMany({ where, include: { tags: true, owners: true, _count: { select: { contacts: true, tickets: true } } }, orderBy: { legalName: 'asc' }, skip: (q.page - 1) * 50, take: 50 }),
    ]);
    return { total, page: q.page, data };
  }

  @Get('companies/:id')
  @Perms('contact.read')
  async company(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.company.findFirst({
      where: { id, organizationId: u.organizationId, deletedAt: null },
      include: { tags: true, owners: true, contacts: { include: { contact: { include: { phones: true } } } } },
    });
    if (!c) throw notFound('Empresa');
    return c;
  }

  @Post('companies')
  @Perms('contact.write')
  async createCompany(@RequestCtx() ctx: Ctx, @Body(zp(CompanyB)) b: z.infer<typeof CompanyB>) {
    const { tagIds, ...rest } = b;
    const c = await this.prisma.company.create({ data: { ...rest, cnpj: rest.cnpj || null, organizationId: ctx.user.organizationId, tags: tagIds ? { connect: tagIds.map((id) => ({ id })) } : undefined } });
    await this.audit.fromCtx(ctx, 'company.create', 'company', c.id);
    return c;
  }

  @Patch('companies/:id')
  @Perms('contact.write')
  async updateCompany(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(CompanyB.partial())) b: Partial<z.infer<typeof CompanyB>>) {
    const cur = await this.prisma.company.findFirst({ where: { id, organizationId: ctx.user.organizationId, deletedAt: null } });
    if (!cur) throw notFound('Empresa');
    const { tagIds, ...rest } = b;
    await this.prisma.company.update({ where: { id }, data: { ...rest, tags: tagIds ? { set: tagIds.map((t) => ({ id: t })) } : undefined } });
    await this.audit.fromCtx(ctx, 'company.update', 'company', id, { fields: Object.keys(b) });
    return { ok: true };
  }

  @Delete('companies/:id')
  @Perms('contact.delete')
  async removeCompany(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.company.updateMany({ where: { id, organizationId: ctx.user.organizationId, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!r.count) throw notFound('Empresa');
    await this.audit.fromCtx(ctx, 'company.delete', 'company', id);
    return { ok: true };
  }

  /** Vínculos contato ↔ empresa, com verificação e escopos autorizados (seção 14). */
  @Put('companies/:id/contacts')
  @Perms('contact.write')
  async links(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(LinkB)) b: z.infer<typeof LinkB>) {
    const c = await this.prisma.company.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!c) throw notFound('Empresa');
    const n = await this.prisma.contact.count({ where: { id: { in: b.map((l) => l.contactId) }, organizationId: ctx.user.organizationId } });
    if (n !== new Set(b.map((l) => l.contactId)).size) throw notFound('Cliente');
    await this.prisma.$transaction([
      this.prisma.contactCompany.deleteMany({ where: { companyId: id } }),
      this.prisma.contactCompany.createMany({ data: b.map((l) => ({ ...l, companyId: id })) }),
    ]);
    await this.audit.fromCtx(ctx, 'company.contacts', 'company', id, b);
    return { ok: true };
  }

  /** Responsável fixo por departamento. */
  @Put('companies/:id/owners')
  @Perms('contact.write')
  async owners(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.array(z.object({ departmentId: z.string().uuid(), userId: z.string().uuid() })).max(20))) b: { departmentId: string; userId: string }[]) {
    const c = await this.prisma.company.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!c) throw notFound('Empresa');
    for (const o of b) {
      const m = await this.prisma.departmentUser.findFirst({ where: { departmentId: o.departmentId, userId: o.userId, department: { organizationId: ctx.user.organizationId } } });
      if (!m) throw badRequest('O responsável precisa pertencer ao departamento.');
    }
    await this.prisma.$transaction([
      this.prisma.companyOwner.deleteMany({ where: { companyId: id } }),
      this.prisma.companyOwner.createMany({ data: b.map((o) => ({ ...o, companyId: id })) }),
    ]);
    await this.audit.fromCtx(ctx, 'company.owners', 'company', id, b);
    return { ok: true };
  }
}
