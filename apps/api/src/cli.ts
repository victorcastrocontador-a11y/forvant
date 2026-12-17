import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { encrypt, randomToken } from './common/crypto';
import { hashPassword } from './common/password';
import { config } from './config';
import { bootstrapOrganization } from './modules/org/bootstrap';

/**
 * Comandos administrativos:
 *   bootstrap --org "Nome" --slug forvant --admin-email email --admin-name "Nome" [--admin-password senha]
 *   seed-dev                      dados de demonstração (bloqueado em produção)
 *   import-zapgestao <arquivo.db> migra contatos, etiquetas, respostas rápidas e histórico do ZapGestão
 */
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const prisma = new PrismaClient();
  try {
    if (cmd === 'bootstrap') {
      const name = opt('org') ?? 'FORVANT Contabilidade Estratégica';
      const email = opt('admin-email');
      if (!email) throw new Error('Informe --admin-email');
      const r = await bootstrapOrganization(prisma, { name, slug: opt('slug') ?? 'forvant', adminEmail: email, adminName: opt('admin-name') ?? 'Administrador', adminPassword: opt('admin-password') });
      console.log(`Organização: ${r.org.name} (${r.org.id})`);
      if (r.adminPassword) console.log(`Administrador ${email} criado. Senha ${opt('admin-password') ? 'informada' : `temporária: ${r.adminPassword}`} (troca obrigatória no primeiro acesso se temporária).`);
      else console.log('Administrador já existia; nenhuma senha alterada.');
      return;
    }
    if (cmd === 'seed-dev') {
      if (config().isProd) throw new Error('seed-dev é bloqueado em produção.');
      await seedDev(prisma);
      return;
    }
    if (cmd === 'import-zapgestao') {
      const file = args[1];
      if (!file) throw new Error('Informe o caminho do zapgestao.db');
      const { importZapGestao } = await import('./scripts/import-zapgestao');
      await importZapGestao(prisma, file, opt('slug') ?? 'forvant');
      return;
    }
    console.log('Comandos: bootstrap | seed-dev | import-zapgestao <arquivo>');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

/** Dados de demonstração — SOMENTE desenvolvimento. Senha de todos: Forvant@2026dev */
async function seedDev(prisma: PrismaClient) {
  const pw = 'Forvant@2026dev';
  const { org } = await bootstrapOrganization(prisma, { name: 'FORVANT Contabilidade Estratégica', slug: 'forvant', adminEmail: 'admin@forvant.dev', adminName: 'Administrador Forvant', adminPassword: pw });
  await prisma.organization.update({ where: { id: org.id }, data: { settings: { ...(org.settings as object), mfaRequiredRoles: [] } } });
  const roles = Object.fromEntries((await prisma.role.findMany({ where: { organizationId: org.id } })).map((r) => [r.key, r.id]));
  const deps = Object.fromEntries((await prisma.department.findMany({ where: { organizationId: org.id } })).map((d) => [d.code, d.id]));
  const hash = await hashPassword(pw);
  const people = [
    { email: 'mariana@forvant.dev', fullName: 'Mariana Alves', displayName: 'Mariana Alves', role: 'agent', dept: 'ATD', sup: false },
    { email: 'lucas@forvant.dev', fullName: 'Lucas Martins', displayName: 'Lucas Martins', role: 'agent', dept: 'FIS', sup: false },
    { email: 'paula@forvant.dev', fullName: 'Paula Ribeiro', displayName: 'Paula Ribeiro', role: 'agent', dept: 'DP', sup: false },
    { email: 'supervisor@forvant.dev', fullName: 'Renato Costa', displayName: 'Renato Costa', role: 'supervisor', dept: 'FIS', sup: true },
    { email: 'auditor@forvant.dev', fullName: 'Helena Prado', displayName: 'Helena Prado', role: 'auditor', dept: 'DIR', sup: false },
  ];
  for (const p of people) {
    const u = await prisma.user.upsert({
      where: { email: p.email },
      create: { organizationId: org.id, email: p.email, fullName: p.fullName, displayName: p.displayName, roleId: roles[p.role], passwordHash: hash, primaryDepartmentId: deps[p.dept], status: 'online', jobTitle: p.role === 'supervisor' ? 'Supervisor Fiscal' : 'Analista' },
      update: {},
    });
    await prisma.departmentUser.upsert({ where: { departmentId_userId: { departmentId: deps[p.dept], userId: u.id } }, create: { departmentId: deps[p.dept], userId: u.id, isSupervisor: p.sup }, update: {} });
    if (p.email === 'mariana@forvant.dev') {
      for (const code of ['CTB', 'FIN', 'COM', 'SOC', 'CTR']) {
        await prisma.departmentUser.upsert({ where: { departmentId_userId: { departmentId: deps[code], userId: u.id } }, create: { departmentId: deps[code], userId: u.id }, update: {} });
      }
    }
  }
  if (!(await prisma.channel.findFirst({ where: { organizationId: org.id } }))) {
    await prisma.channel.create({ data: { organizationId: org.id, kind: 'sandbox', name: 'Simulador (desenvolvimento)', displayPhone: '+55 11 4000-0000', webhookKey: randomToken(18), verifyToken: randomToken(18), isDefault: true, credentialsEnc: encrypt(JSON.stringify({ accessToken: 'sandbox' })) } });
  }
  const company = await prisma.company.upsert({
    where: { id: (await prisma.company.findFirst({ where: { organizationId: org.id, cnpj: '11222333000181' } }))?.id ?? randomUUID() },
    create: { organizationId: org.id, cnpj: '11222333000181', legalName: 'Padaria Bom Pão Ltda', tradeName: 'Bom Pão', taxRegime: 'simples_nacional' },
    update: {},
  });
  const contact = await prisma.contactPhone.findFirst({ where: { organizationId: org.id, e164: '+5511988887777' } });
  if (!contact) {
    const c = await prisma.contact.create({ data: { organizationId: org.id, name: 'Ana Souza', email: 'ana@bompao.dev', phones: { create: { organizationId: org.id, e164: '+5511988887777', waId: '5511988887777' } } } });
    await prisma.contactCompany.create({ data: { contactId: c.id, companyId: company.id, role: 'Sócia-administradora', verified: true, scopes: ['fiscal', 'pessoal', 'financeiro', 'contabil'] } });
  }
  const quick = [
    { shortcut: 'docs', title: 'Solicitação de documentos', body: 'Olá, {{cliente.primeiro_nome}}! Para darmos andamento, por favor envie os documentos referentes a {{empresa.nome}}. Protocolo {{protocolo}}.' },
    { shortcut: 'guia', title: 'Envio de guia tributária', body: 'Segue a guia solicitada da empresa {{empresa.nome}}. Vencimento: {{prazo}}. Qualquer dúvida, estamos à disposição.' },
    { shortcut: 'extrato', title: 'Solicitação de extratos bancários', body: 'Poderia nos enviar os extratos bancários do mês de referência, em PDF ou OFX? Obrigado!' },
    { shortcut: 'encerrar', title: 'Encerramento de atendimento', body: 'Posso ajudar em algo mais? Caso não, vou encerrar este atendimento (protocolo {{protocolo}}).' },
  ];
  for (const q of quick) await prisma.quickReply.upsert({ where: { organizationId_shortcut: { organizationId: org.id, shortcut: q.shortcut } }, create: { ...q, organizationId: org.id }, update: {} });
  if (!(await prisma.slaPolicy.count({ where: { organizationId: org.id } }))) {
    await prisma.slaPolicy.createMany({
      data: [
        { organizationId: org.id, name: 'Padrão', firstResponseMinutes: 60, resolutionMinutes: 16 * 60 },
        { organizationId: org.id, name: 'Urgente', priority: 'urgent', firstResponseMinutes: 15, resolutionMinutes: 4 * 60 },
      ],
    });
  }
  for (const t of [{ name: 'VIP', color: '#A16207' }, { name: 'Simples Nacional', color: '#0B76B8' }, { name: 'Pendência documental', color: '#C2570C' }]) {
    await prisma.tag.upsert({ where: { organizationId_name: { organizationId: org.id, name: t.name } }, create: { ...t, organizationId: org.id }, update: {} });
  }
  console.log('Dados de demonstração criados. Usuários (senha Forvant@2026dev): admin@, mariana@, lucas@, paula@, supervisor@, auditor@forvant.dev');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
