import { Injectable } from '@nestjs/common';
import { NoteKind } from '@prisma/client';
import { Ctx } from '../../common/auth';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { RealtimeService } from '../../infra/realtime.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AccessService } from './access.service';

const EDIT_WINDOW_MS = 15 * 60_000;

/**
 * Anotações internas (seção 13). Ficam em tabela própria e NUNCA passam pela fila de envio ao cliente.
 */
@Injectable()
export class NotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly notifications: NotificationsService,
    private readonly rt: RealtimeService,
    private readonly audit: AuditService,
  ) {}

  async create(ctx: Ctx, ticketId: string, input: { body: string; kind?: NoteKind; mentions?: string[]; attachmentIds?: string[] }) {
    const u = ctx.user;
    if (!u.permissions.has('ticket.reply')) throw forbidden('Seu perfil não pode registrar anotações.');
    const t = await this.access.ticketFor(u, ticketId);
    const body = input.body?.trim();
    if (!body) throw badRequest('Escreva a anotação.');
    const mentions = [...new Set(input.mentions ?? [])];
    if (mentions.length) {
      const n = await this.prisma.user.count({ where: { id: { in: mentions }, organizationId: u.organizationId, active: true } });
      if (n !== mentions.length) throw badRequest('Usuário mencionado inválido.');
    }
    const attIds = input.attachmentIds ?? [];
    const atts = attIds.length
      ? await this.prisma.attachment.findMany({ where: { id: { in: attIds }, organizationId: u.organizationId, uploadedById: u.id, messageId: null, noteId: null, status: 'ready' } })
      : [];
    if (atts.length !== attIds.length) throw badRequest('Anexo inválido.');
    const note = await this.prisma.$transaction(async (tx) => {
      const n = await tx.internalNote.create({ data: { organizationId: u.organizationId, ticketId: t.id, authorId: u.id, kind: input.kind ?? 'note', body, mentions } });
      if (atts.length) await tx.attachment.updateMany({ where: { id: { in: atts.map((a) => a.id) } }, data: { noteId: n.id, ticketId: t.id } });
      return n;
    });
    const recipients = new Set(mentions.filter((m) => m !== u.id));
    if (note.kind === 'help_request') for (const s of await this.notifications.supervisorsOf(t.currentDepartmentId)) if (s !== u.id) recipients.add(s);
    await this.notifications.notify({
      organizationId: u.organizationId,
      userIds: [...recipients],
      type: note.kind === 'help_request' ? 'note.help_request' : 'note.mention',
      title: note.kind === 'help_request' ? `${u.displayName} pediu apoio em ${t.protocol}` : `${u.displayName} mencionou você em ${t.protocol}`,
      body: body.slice(0, 200),
      ticketId: t.id,
    });
    this.rt.ticket(t, 'note.created', [...recipients].map((r) => `user:${r}`), { noteId: note.id });
    await this.audit.fromCtx(ctx, 'note.create', 'ticket', t.id, { noteId: note.id, kind: note.kind });
    return note;
  }

  async update(ctx: Ctx, noteId: string, body: string) {
    const n = await this.prisma.internalNote.findFirst({ where: { id: noteId, organizationId: ctx.user.organizationId, deletedAt: null } });
    if (!n) throw notFound('Anotação');
    if (n.authorId !== ctx.user.id) throw forbidden('Somente o autor pode editar a anotação.');
    if (Date.now() - n.createdAt.getTime() > EDIT_WINDOW_MS) throw forbidden('O prazo de edição (15 minutos) expirou.');
    const r = await this.prisma.internalNote.update({ where: { id: n.id }, data: { body: body.trim(), editedAt: new Date() } });
    await this.audit.fromCtx(ctx, 'note.update', 'ticket', n.ticketId, { noteId: n.id, before: n.body });
    return r;
  }

  async remove(ctx: Ctx, noteId: string) {
    const n = await this.prisma.internalNote.findFirst({ where: { id: noteId, organizationId: ctx.user.organizationId, deletedAt: null } });
    if (!n) throw notFound('Anotação');
    if (n.authorId !== ctx.user.id) throw forbidden('Somente o autor pode remover a anotação.');
    if (Date.now() - n.createdAt.getTime() > EDIT_WINDOW_MS) throw forbidden('O prazo de remoção (15 minutos) expirou.');
    await this.prisma.internalNote.update({ where: { id: n.id }, data: { deletedAt: new Date() } });
    await this.audit.fromCtx(ctx, 'note.delete', 'ticket', n.ticketId, { noteId: n.id, body: n.body });
    return { ok: true };
  }
}
