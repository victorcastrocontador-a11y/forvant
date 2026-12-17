import { Injectable, Logger } from '@nestjs/common';
import { orgSettings } from '../../common/defaults';
import { PrismaService } from '../../infra/prisma.service';
import { QueuesService } from '../../infra/queues.service';
import { StorageService } from '../../infra/storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RoutingService } from '../tickets/routing.service';
import { SlaService } from '../tickets/sla.service';
import { TicketStateService } from '../tickets/ticket-state.service';
import { RealtimeService } from '../../infra/realtime.service';

@Injectable()
export class MaintenanceService {
  private readonly log = new Logger('Manutenção');

  constructor(
    private readonly prisma: PrismaService,
    private readonly sla: SlaService,
    private readonly routing: RoutingService,
    private readonly state: TicketStateService,
    private readonly queues: QueuesService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly rt: RealtimeService,
  ) {}

  /** Executado a cada minuto pelo worker. */
  async everyMinute() {
    await this.sla.scan();
    await this.routing.redistributeWaiting();
    await this.closeExpiredResolved();
    await this.wakeScheduled();
    await this.requeueStale();
  }

  /** "Resolvido" vira "Encerrado" após a janela de reabertura. */
  async closeExpiredResolved() {
    const orgs = await this.prisma.organization.findMany({ select: { id: true, settings: true } });
    for (const o of orgs) {
      const hours = orgSettings(o.settings).reopenWindowHours;
      const list = await this.prisma.ticket.findMany({ where: { organizationId: o.id, status: 'resolved', resolvedAt: { lt: new Date(Date.now() - hours * 3600_000) } }, take: 500 });
      for (const t of list) {
        await this.prisma.$transaction(async (tx) => {
          const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
          if (fresh.status !== 'resolved') return;
          await this.state.setStatus(tx, fresh, 'closed', null, 'Encerrado automaticamente após o prazo de reabertura', { closeReason: fresh.closeReason ?? 'Resolvido' });
          await tx.conversation.updateMany({ where: { currentTicketId: t.id }, data: { currentTicketId: null } });
        });
      }
    }
  }

  async wakeScheduled() {
    const due = await this.prisma.ticket.findMany({ where: { status: 'scheduled', scheduledFor: { lte: new Date() } }, take: 500 });
    for (const t of due) {
      const r = await this.prisma.$transaction(async (tx) => this.state.setStatus(tx, await tx.ticket.findUniqueOrThrow({ where: { id: t.id } }), 'in_progress', null, 'Data agendada atingida'));
      if (t.assigneeId) await this.notifications.notify({ organizationId: t.organizationId, userIds: [t.assigneeId], type: 'ticket.scheduled', title: `Retorno agendado — ${t.protocol}`, ticketId: t.id });
      this.rt.ticket(r);
    }
  }

  /** Reenfileira trabalho que ficou sem job (ex.: Redis indisponível no momento do enfileiramento). */
  async requeueStale() {
    const cutoff = new Date(Date.now() - 2 * 60_000);
    const events = await this.prisma.webhookEvent.findMany({ where: { status: 'pending', receivedAt: { lt: cutoff } }, take: 200, select: { id: true } });
    for (const e of events) await this.queues.add('inbound', 'event', { eventId: e.id }, { jobId: `${e.id}:requeue:${Math.floor(Date.now() / 600_000)}` });
    const msgs = await this.prisma.message.findMany({ where: { status: 'queued', direction: 'outbound', createdAt: { lt: cutoff } }, take: 200, select: { id: true } });
    for (const m of msgs) await this.queues.add('outbound', 'send', { messageId: m.id }, { jobId: `out:${m.id}:requeue:${Math.floor(Date.now() / 600_000)}` });
    const media = await this.prisma.attachment.findMany({ where: { status: 'pending', externalMediaId: { not: null }, createdAt: { lt: cutoff } }, take: 200, select: { id: true } });
    for (const a of media) await this.queues.add('media', 'download', { attachmentId: a.id }, { jobId: `media:${a.id}:requeue:${Math.floor(Date.now() / 600_000)}` });
  }

  /** Política de retenção (DATABASE.md §7), diária. */
  async retention() {
    const orgs = await this.prisma.organization.findMany({ select: { id: true, settings: true } });
    let anonymized = 0;
    for (const o of orgs) {
      const r = orgSettings(o.settings).retention;
      await this.prisma.webhookEvent.deleteMany({ where: { organizationId: o.id, status: { in: ['processed', 'ignored'] }, receivedAt: { lt: new Date(Date.now() - r.webhookEventsDays * 86400_000) } } });
      await this.prisma.session.deleteMany({ where: { user: { organizationId: o.id }, OR: [{ expiresAt: { lt: new Date(Date.now() - r.sessionsDays * 86400_000) } }, { revokedAt: { lt: new Date(Date.now() - r.sessionsDays * 86400_000) } }] } });
      const limit = new Date(Date.now() - r.messagesDays * 86400_000);
      const old = await this.prisma.ticket.findMany({ where: { organizationId: o.id, status: { in: ['closed', 'cancelled'] }, closedAt: { lt: limit } }, select: { id: true }, take: 500 });
      for (const t of old) {
        const atts = await this.prisma.attachment.findMany({ where: { ticketId: t.id, storageKey: { not: null } } });
        for (const a of atts) await this.storage.remove(a.storageKey!).catch(() => undefined);
        await this.prisma.attachment.updateMany({ where: { ticketId: t.id }, data: { storageKey: null, status: 'failed', error: 'Removido pela política de retenção' } });
        const r1 = await this.prisma.message.updateMany({ where: { ticketId: t.id, body: { not: null } }, data: { body: null, bodySent: null, meta: { anonymized: true } } });
        await this.prisma.internalNote.updateMany({ where: { ticketId: t.id }, data: { body: '[removido pela política de retenção]' } });
        anonymized += r1.count;
      }
    }
    if (anonymized) this.log.log(`Retenção: ${anonymized} mensagem(ns) anonimizada(s).`);
  }
}
