import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Channel, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuthUser, Ctx, CurrentUser, Perms, RequestCtx } from '../../common/auth';
import { encrypt, randomToken } from '../../common/crypto';
import { badRequest, notFound } from '../../common/errors';
import { zp } from '../../common/zod';
import { config } from '../../config';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { QueuesService } from '../../infra/queues.service';
import { InboundService } from '../tickets/inbound.service';
import { ProviderError } from './provider';
import { ProvidersService } from './providers.service';

const ChannelB = z.object({
  kind: z.enum(['whatsapp_cloud', 'sandbox']),
  name: z.string().trim().min(2).max(100),
  displayPhone: z.string().max(30).nullish(),
  externalPhoneId: z.string().max(40).nullish(),
  wabaId: z.string().max(40).nullish(),
  accessToken: z.string().max(1000).nullish(),
  appSecret: z.string().max(200).nullish(),
  isDefault: z.boolean().optional(),
  status: z.enum(['active', 'disabled']).optional(),
});
const BotFlowB = z.object({
  enabled: z.boolean(),
  maxAttempts: z.number().int().min(1).max(5),
  askCompany: z.boolean(),
  options: z.array(z.object({ key: z.string().trim().min(1).max(3), label: z.string().trim().min(1).max(60), departmentId: z.string().uuid().nullable(), human: z.boolean().optional() })).max(15),
});

function publicChannel(c: Channel) {
  const { credentialsEnc, verifyToken, ...rest } = c;
  return {
    ...rest,
    hasCredentials: !!credentialsEnc,
    verifyToken,
    webhookUrl: `${config().APP_URL.replace(/\/$/, '')}/api/v1/webhooks/whatsapp/${c.webhookKey}`,
  };
}

@ApiTags('channels')
@Controller()
export class ChannelsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly providers: ProvidersService,
    private readonly inbound: InboundService,
    private readonly queues: QueuesService,
  ) {}

  @Get('channels')
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.channel.findMany({ where: { organizationId: u.organizationId }, orderBy: { createdAt: 'asc' } });
    if (!u.permissions.has('channel.manage')) return rows.map((c) => ({ id: c.id, name: c.name, kind: c.kind, displayPhone: c.displayPhone, status: c.status, isDefault: c.isDefault }));
    return rows.map(publicChannel);
  }

  @Post('channels')
  @Perms('channel.manage')
  async create(@RequestCtx() ctx: Ctx, @Body(zp(ChannelB)) b: z.infer<typeof ChannelB>) {
    if (b.kind === 'sandbox' && !config().sandboxEnabled) throw badRequest('O simulador não está disponível em produção.');
    if (b.kind === 'whatsapp_cloud' && (!b.externalPhoneId || !b.accessToken)) throw badRequest('Informe o Phone Number ID e o token de acesso.');
    const c = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.channel.updateMany({ where: { organizationId: ctx.user.organizationId }, data: { isDefault: false } });
      return tx.channel.create({
        data: {
          organizationId: ctx.user.organizationId,
          kind: b.kind,
          name: b.name,
          displayPhone: b.displayPhone ?? null,
          externalPhoneId: b.externalPhoneId ?? null,
          wabaId: b.wabaId ?? null,
          credentialsEnc: b.accessToken ? encrypt(JSON.stringify({ accessToken: b.accessToken, appSecret: b.appSecret ?? undefined })) : null,
          webhookKey: randomToken(18),
          verifyToken: randomToken(18),
          isDefault: b.isDefault ?? false,
        },
      });
    });
    await this.audit.fromCtx(ctx, 'channel.create', 'channel', c.id, { kind: b.kind, name: b.name });
    return publicChannel(c);
  }

  private async own(orgId: string, id: string) {
    const c = await this.prisma.channel.findFirst({ where: { id, organizationId: orgId } });
    if (!c) throw notFound('Canal');
    return c;
  }

  @Patch('channels/:id')
  @Perms('channel.manage')
  async update(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(ChannelB.partial())) b: Partial<z.infer<typeof ChannelB>>) {
    const cur = await this.own(ctx.user.organizationId, id);
    const data: Prisma.ChannelUpdateInput = { name: b.name, displayPhone: b.displayPhone, externalPhoneId: b.externalPhoneId, wabaId: b.wabaId, status: b.status, isDefault: b.isDefault };
    if (b.accessToken) data.credentialsEnc = encrypt(JSON.stringify({ accessToken: b.accessToken, appSecret: b.appSecret ?? undefined }));
    const c = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.channel.updateMany({ where: { organizationId: ctx.user.organizationId, id: { not: id } }, data: { isDefault: false } });
      return tx.channel.update({ where: { id: cur.id }, data });
    });
    await this.audit.fromCtx(ctx, 'channel.update', 'channel', id, { ...b, accessToken: b.accessToken ? '***' : undefined, appSecret: b.appSecret ? '***' : undefined });
    return publicChannel(c);
  }

  @Post('channels/:id/rotate-webhook')
  @HttpCode(200)
  @Perms('channel.manage')
  async rotate(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    await this.own(ctx.user.organizationId, id);
    const c = await this.prisma.channel.update({ where: { id }, data: { webhookKey: randomToken(18), verifyToken: randomToken(18) } });
    await this.audit.fromCtx(ctx, 'channel.rotate_webhook', 'channel', id);
    return publicChannel(c);
  }

  @Get('channels/:id/bot-flow')
  async botFlow(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.inbound.botFlow(await this.own(u.organizationId, id));
  }

  @Put('channels/:id/bot-flow')
  @Perms('settings.manage')
  async putBotFlow(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(BotFlowB)) b: z.infer<typeof BotFlowB>) {
    await this.own(ctx.user.organizationId, id);
    if (b.enabled && !b.options.some((o) => o.human)) throw badRequest('Inclua sempre uma opção de atendimento humano.');
    if (new Set(b.options.map((o) => o.key)).size !== b.options.length) throw badRequest('As opções devem ter números diferentes.');
    await this.prisma.channel.update({ where: { id }, data: { botFlow: b as unknown as Prisma.InputJsonValue } });
    await this.audit.fromCtx(ctx, 'channel.bot_flow', 'channel', id, b);
    return b;
  }

  @Get('channels/:id/health')
  @Perms('channel.manage')
  async health(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.own(u.organizationId, id);
    const since = new Date(Date.now() - 24 * 3600_000);
    const [failedEvents, pendingEvents, failedMessages, sent24h, received24h] = await Promise.all([
      this.prisma.webhookEvent.count({ where: { channelId: id, status: 'failed' } }),
      this.prisma.webhookEvent.count({ where: { channelId: id, status: 'pending' } }),
      this.prisma.message.count({ where: { channelId: id, status: 'failed', createdAt: { gte: since } } }),
      this.prisma.message.count({ where: { channelId: id, direction: 'outbound', createdAt: { gte: since } } }),
      this.prisma.message.count({ where: { channelId: id, direction: 'inbound', createdAt: { gte: since } } }),
    ]);
    return { status: c.status, lastWebhookAt: c.lastWebhookAt, lastError: c.lastError, failedEvents, pendingEvents, failedMessages24h: failedMessages, sent24h, received24h };
  }

  @Get('channels/:id/templates')
  async templates(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.own(u.organizationId, id);
    return this.prisma.messageTemplate.findMany({ where: { channelId: id }, orderBy: { name: 'asc' } });
  }

  @Post('channels/:id/templates/sync')
  @HttpCode(200)
  @Perms('channel.manage')
  async sync(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.own(ctx.user.organizationId, id);
    let list;
    try {
      list = await this.providers.for(c).listTemplates(c);
    } catch (e) {
      throw badRequest(e instanceof ProviderError ? e.message : 'Falha ao consultar modelos.');
    }
    for (const t of list) {
      await this.prisma.messageTemplate.upsert({
        where: { channelId_name_language: { channelId: id, name: t.name, language: t.language } },
        create: { organizationId: c.organizationId, channelId: id, name: t.name, language: t.language, category: t.category, status: t.status, components: t.components as Prisma.InputJsonValue },
        update: { category: t.category, status: t.status, components: t.components as Prisma.InputJsonValue, syncedAt: new Date() },
      });
    }
    await this.audit.fromCtx(ctx, 'channel.templates_sync', 'channel', id, { count: list.length });
    return { count: list.length };
  }

  /** Simulador (somente desenvolvimento/homologação): injeta uma mensagem como se viesse do cliente. */
  @Post('channels/:id/sandbox/inbound')
  @HttpCode(200)
  @Perms('channel.manage')
  async simulate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ from: z.string().min(8).max(20), name: z.string().max(100).optional(), text: z.string().max(4096).optional(), file: z.object({ name: z.string().max(200), mimeType: z.string().max(100), dataBase64: z.string().max(7_000_000) }).optional() }))) b: { from: string; name?: string; text?: string; file?: { name: string; mimeType: string; dataBase64: string } }) {
    const c = await this.own(u.organizationId, id);
    if (c.kind !== 'sandbox' || !config().sandboxEnabled) throw badRequest('Disponível apenas para canais do simulador em ambiente de desenvolvimento.');
    const msg: Record<string, unknown> = { from: b.from, name: b.name, id: `sbx-in-${randomUUID()}`, timestamp: Date.now(), type: 'text', text: b.text };
    if (b.file) {
      msg.type = b.file.mimeType.startsWith('image/') ? 'image' : b.file.mimeType.startsWith('audio/') ? 'audio' : b.file.mimeType.startsWith('video/') ? 'video' : 'document';
      msg.media = { id: `sbx-media-${randomUUID()}`, mimeType: b.file.mimeType, fileName: b.file.name, caption: b.text, dataBase64: b.file.dataBase64 };
    }
    return this.inbound.receive(c.webhookKey, undefined, {}, { messages: [msg] });
  }

  @Get('integrations/events')
  @Perms('channel.manage')
  events(@CurrentUser() u: AuthUser, @Query(zp(z.object({ status: z.enum(['pending', 'processed', 'failed', 'ignored']).optional() }))) q: { status?: 'pending' | 'processed' | 'failed' | 'ignored' }) {
    return this.prisma.webhookEvent.findMany({
      where: { organizationId: u.organizationId, ...(q.status ? { status: q.status } : {}) },
      select: { id: true, channelId: true, provider: true, status: true, attempts: true, error: true, receivedAt: true, processedAt: true },
      orderBy: { receivedAt: 'desc' },
      take: 200,
    });
  }

  @Get('integrations/failed-messages')
  @Perms('channel.manage')
  failedMessages(@CurrentUser() u: AuthUser) {
    return this.prisma.message.findMany({
      where: { organizationId: u.organizationId, status: 'failed' },
      select: { id: true, ticketId: true, error: true, createdAt: true, authorName: true, ticket: { select: { protocol: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Post('integrations/events/:id/reprocess')
  @HttpCode(200)
  @Perms('channel.manage')
  async reprocess(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    const ev = await this.prisma.webhookEvent.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!ev) throw notFound('Evento');
    await this.prisma.webhookEvent.update({ where: { id }, data: { status: 'pending', error: null } });
    await this.queues.add('inbound', 'event', { eventId: id }, { jobId: `${id}:manual:${Date.now()}` });
    await this.audit.fromCtx(ctx, 'integration.reprocess', 'webhook_event', id);
    return { ok: true };
  }

  @Get('integrations/queues')
  @Perms('channel.manage')
  queuesStatus() {
    if (this.queues.inline) return {};
    return this.queues.counts();
  }
}
