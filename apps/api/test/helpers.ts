import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { randomToken } from '../src/common/crypto';
import { hashPassword } from '../src/common/password';
import { PrismaService } from '../src/infra/prisma.service';
import { QueuesService } from '../src/infra/queues.service';
import { redis } from '../src/infra/redis';
import { SandboxProvider } from '../src/modules/channels/sandbox.provider';
import { JobsProcessor } from '../src/modules/jobs/jobs.processor';
import { bootstrapOrganization } from '../src/modules/org/bootstrap';
import { OrgService } from '../src/modules/org/org.service';

export const PASSWORD = 'Senha-de-teste-123';

export interface World {
  app: INestApplication;
  prisma: PrismaService;
  queues: QueuesService;
  sandbox: SandboxProvider;
  orgId: string;
  channelId: string;
  channelKey: string;
  deps: Record<string, string>;
  users: Record<string, string>;
  drain: () => Promise<void>;
  agent: (who: string) => Promise<request.Agent>;
  inbound: (from: string, text: string, extra?: Record<string, unknown>) => request.Test;
}

export async function createWorld(): Promise<World> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  await app.init();
  const prisma = app.get(PrismaService);
  const queues = app.get(QueuesService);
  const sandbox = app.get(SandboxProvider);
  const processor = app.get(JobsProcessor);
  await redis().flushdb();

  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  app.get(OrgService).invalidate();
  queues.clearPending();
  sandbox.outbox.length = 0;

  const { org } = await bootstrapOrganization(prisma, { name: 'FORVANT Contabilidade Estratégica', slug: 'forvant', adminEmail: 'admin@teste.dev', adminName: 'Admin Teste', adminPassword: PASSWORD });
  // expediente 24x7 nos testes e 2FA opcional (testado à parte)
  await prisma.businessHours.updateMany({ where: { organizationId: org.id }, data: { intervals: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '00:00', end: '24:00' })) } });
  await prisma.organization.update({ where: { id: org.id }, data: { settings: { mfaRequiredRoles: [] } } });
  const deps = Object.fromEntries((await prisma.department.findMany({ where: { organizationId: org.id } })).map((d) => [d.code, d.id]));
  const roles = Object.fromEntries((await prisma.role.findMany({ where: { organizationId: org.id } })).map((r) => [r.key, r.id]));
  const hash = await hashPassword(PASSWORD);
  const users: Record<string, string> = { admin: (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@teste.dev' } })).id };
  const mk = async (key: string, name: string, role: string, dept: string, sup = false, status: 'online' | 'offline' = 'online') => {
    const u = await prisma.user.create({
      data: { organizationId: org.id, email: `${key}@teste.dev`, fullName: name, displayName: name, roleId: roles[role], passwordHash: hash, status, primaryDepartmentId: deps[dept], departments: { create: { departmentId: deps[dept], isSupervisor: sup } } },
    });
    users[key] = u.id;
  };
  await mk('mariana', 'Mariana Alves', 'agent', 'ATD');
  await mk('lucas', 'Lucas Martins', 'agent', 'FIS');
  await mk('bruno', 'Bruno Lima', 'agent', 'FIS', false, 'offline');
  await mk('paula', 'Paula Ribeiro', 'agent', 'DP');
  await mk('renato', 'Renato Costa', 'supervisor', 'FIS', true, 'offline'); // supervisor fora da distribuição
  await mk('helena', 'Helena Prado', 'auditor', 'DIR');
  const ch = await prisma.channel.create({ data: { organizationId: org.id, kind: 'sandbox', name: 'Sandbox', webhookKey: randomToken(12), verifyToken: randomToken(12), isDefault: true } });
  await prisma.slaPolicy.create({ data: { organizationId: org.id, name: 'Padrão', firstResponseMinutes: 60, resolutionMinutes: 480 } });

  const drain = () => queues.drain((q, n, d) => processor.handle(q, n, d, true) as Promise<unknown>);
  const agents = new Map<string, request.Agent>();
  const agent = async (who: string) => {
    if (agents.has(who)) return agents.get(who)!;
    const a = request.agent(app.getHttpServer());
    a.set('X-Requested-With', 'fvt');
    const r = await a.post('/api/v1/auth/login').send({ email: `${who}@teste.dev`, password: PASSWORD });
    if (r.status !== 200) throw new Error(`login ${who}: ${r.status} ${JSON.stringify(r.body)}`);
    agents.set(who, a);
    return a;
  };
  let seq = 0;
  const inbound = (from: string, text: string, extra: Record<string, unknown> = {}) =>
    request(app.getHttpServer())
      .post(`/api/v1/webhooks/whatsapp/${ch.webhookKey}`)
      .send({ messages: [{ from, name: 'Cliente ' + from.slice(-4), id: `in-${from}-${Date.now()}-${seq++}`, text, ...extra }] });

  return { app, prisma, queues, sandbox, orgId: org.id, channelId: ch.id, channelKey: ch.webhookKey, deps, users, drain, agent, inbound };
}

export async function closeWorld(w: World) {
  await w.app.close();
}

/** Responde ao menu do bot escolhendo a opção do departamento. */
export async function openTicketIn(w: World, from: string, option: string) {
  await w.inbound(from, 'Olá').expect(200);
  await w.drain();
  await w.inbound(from, option).expect(200);
  await w.drain();
  const phone = await w.prisma.contactPhone.findFirstOrThrow({ where: { e164: '+' + from } });
  return w.prisma.ticket.findFirstOrThrow({ where: { contactId: phone.contactId }, orderBy: { openedAt: 'desc' } });
}
