import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthUser, Ctx, CurrentUser, Perms, RequestCtx } from '../../common/auth';
import { zp } from '../../common/zod';
import { PrismaService } from '../../infra/prisma.service';
import { AccessService } from './access.service';
import { MessagingService } from './messaging.service';
import { NotesService } from './notes.service';
import { TICKET_VIEWS, TicketsService } from './tickets.service';

const Priority = z.enum(['low', 'normal', 'high', 'urgent']);
const Status = z.enum(['new', 'awaiting_distribution', 'awaiting_agent', 'in_progress', 'awaiting_customer', 'awaiting_internal', 'transfer_pending', 'scheduled', 'resolved', 'closed', 'reopened', 'cancelled']);

const ListQ = z.object({
  view: z.enum(TICKET_VIEWS).optional(),
  q: z.string().max(100).optional(),
  departmentId: z.string().uuid().optional(),
  assigneeId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  priority: Priority.optional(),
  status: Status.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
const OpenB = z.object({
  contactId: z.string().uuid(),
  channelId: z.string().uuid().nullish(),
  companyId: z.string().uuid().nullish(),
  departmentId: z.string().uuid(),
  subject: z.string().max(300).nullish(),
  priority: Priority.optional(),
  assignToMe: z.boolean().optional(),
  makeCurrent: z.boolean().optional(),
});
const UpdateB = z.object({
  subject: z.string().max(300).nullish(),
  requestType: z.string().max(100).nullish(),
  priority: Priority.optional(),
  companyId: z.string().uuid().nullish(),
  tagIds: z.array(z.string().uuid()).max(30).optional(),
});
const TransferB = z.object({
  toDepartmentId: z.string().uuid().nullish(),
  toUserId: z.string().uuid().nullish(),
  reason: z.string().trim().min(3).max(500),
  note: z.string().max(5000).nullish(),
});
const MessageB = z.object({
  clientMessageId: z.string().min(8).max(64),
  body: z.string().max(4096).nullish(),
  attachmentIds: z.array(z.string().uuid()).max(10).optional(),
  replyToId: z.string().uuid().nullish(),
});
const NoteB = z.object({
  body: z.string().trim().min(1).max(10000),
  kind: z.enum(['note', 'help_request', 'technical_guidance']).optional(),
  mentions: z.array(z.string().uuid()).max(20).optional(),
  attachmentIds: z.array(z.string().uuid()).max(10).optional(),
});

@ApiTags('tickets')
@Controller()
export class TicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly messaging: MessagingService,
    private readonly notes: NotesService,
    private readonly access: AccessService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('tickets')
  list(@CurrentUser() u: AuthUser, @Query(zp(ListQ)) q: z.infer<typeof ListQ>) {
    return this.tickets.list(u, q);
  }

  @Get('tickets/counters')
  counters(@CurrentUser() u: AuthUser) {
    return this.tickets.counters(u);
  }

  @Post('tickets')
  @Perms('ticket.create')
  open(@RequestCtx() ctx: Ctx, @Body(zp(OpenB)) b: z.infer<typeof OpenB>) {
    return this.tickets.openManual(ctx, b);
  }

  @Get('tickets/:id')
  detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.detail(u, id);
  }

  @Get('tickets/:id/timeline')
  timeline(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(zp(z.object({ all: z.enum(['0', '1']).optional(), before: z.coerce.date().optional() }))) q: { all?: string; before?: Date }) {
    return this.tickets.timeline(u, id, { allTickets: q.all === '1', before: q.before });
  }

  @Get('tickets/:id/history')
  history(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.history(u, id);
  }

  @Patch('tickets/:id')
  update(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(UpdateB)) b: z.infer<typeof UpdateB>) {
    return this.tickets.update(ctx, id, b);
  }

  @Post('tickets/:id/claim')
  @HttpCode(200)
  @Perms('ticket.claim')
  claim(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.claim(ctx, id);
  }

  @Post('tickets/:id/assign')
  @HttpCode(200)
  @Perms('ticket.assign')
  assign(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ userId: z.string().uuid() }))) b: { userId: string }) {
    return this.tickets.assign(ctx, id, b.userId);
  }

  @Post('tickets/:id/transfer')
  @HttpCode(200)
  transfer(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(TransferB)) b: z.infer<typeof TransferB>) {
    return this.tickets.transfer(ctx, id, b);
  }

  @Post('tickets/:id/status')
  @HttpCode(200)
  status(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ status: Status, reason: z.string().max(500).nullish(), scheduledFor: z.coerce.date().nullish() }))) b: { status: z.infer<typeof Status>; reason?: string | null; scheduledFor?: Date | null }) {
    return this.tickets.changeStatus(ctx, id, b.status, b.reason, b.scheduledFor);
  }

  @Post('tickets/:id/close')
  @HttpCode(200)
  close(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ reason: z.string().trim().min(3).max(500), sendClosingMessage: z.boolean().optional(), sendSurvey: z.boolean().optional() }))) b: { reason: string; sendClosingMessage?: boolean; sendSurvey?: boolean }) {
    return this.tickets.close(ctx, id, b);
  }

  @Post('tickets/:id/reopen')
  @HttpCode(200)
  reopen(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ reason: z.string().trim().min(3).max(500) }))) b: { reason: string }) {
    return this.tickets.reopen(ctx, id, b.reason);
  }

  @Post('tickets/:id/current')
  @HttpCode(200)
  current(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.makeCurrent(ctx, id);
  }

  @Put('tickets/:id/favorite')
  fav(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.setFavorite(u, id, true);
  }

  @Delete('tickets/:id/favorite')
  unfav(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.setFavorite(u, id, false);
  }

  @Post('tickets/:id/read')
  @HttpCode(200)
  read(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.markRead(u, id);
  }

  @Post('tickets/:id/messages')
  @HttpCode(202)
  async send(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zp(MessageB)) b: z.infer<typeof MessageB>) {
    const t = await this.access.ticketForReply(u, id);
    return this.messaging.sendAgent(u, t, b);
  }

  @Post('tickets/:id/messages/template')
  @HttpCode(202)
  async template(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ name: z.string().max(200), language: z.string().max(20).default('pt_BR'), params: z.array(z.string().max(1000)).max(20).default([]) }))) b: { name: string; language: string; params: string[] }) {
    const t = await this.access.ticketForReply(u, id);
    return this.messaging.sendTemplate(u, t, b.name, b.language, b.params);
  }

  @Post('messages/:id/retry')
  @HttpCode(202)
  async retry(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.message.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!m?.ticketId) return { ok: false };
    await this.access.ticketForReply(u, m.ticketId);
    await this.messaging.retry(id);
    return { ok: true };
  }

  @Post('tickets/:id/notes')
  note(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(NoteB)) b: z.infer<typeof NoteB>) {
    return this.notes.create(ctx, id, b);
  }

  @Patch('notes/:id')
  editNote(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body(zp(z.object({ body: z.string().trim().min(1).max(10000) }))) b: { body: string }) {
    return this.notes.update(ctx, id, b.body);
  }

  @Delete('notes/:id')
  delNote(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    return this.notes.remove(ctx, id);
  }
}
