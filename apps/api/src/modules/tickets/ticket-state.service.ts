import { Injectable } from '@nestjs/common';
import { Prisma, Ticket, TicketStatus } from '@prisma/client';
import { conflict } from '../../common/errors';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { SlaService } from './sla.service';

/** Transições permitidas (SOFTWARE_DESIGN.md §3.2). Status finais só saem por reabertura. */
const ALLOWED: Record<TicketStatus, TicketStatus[]> = {
  new: ['awaiting_distribution', 'awaiting_agent', 'in_progress', 'cancelled', 'closed', 'resolved'],
  awaiting_distribution: ['awaiting_agent', 'in_progress', 'cancelled', 'closed', 'resolved', 'scheduled'],
  awaiting_agent: ['in_progress', 'awaiting_distribution', 'awaiting_customer', 'awaiting_internal', 'scheduled', 'transfer_pending', 'resolved', 'closed', 'cancelled'],
  in_progress: ['awaiting_customer', 'awaiting_internal', 'transfer_pending', 'scheduled', 'resolved', 'closed', 'cancelled', 'awaiting_agent', 'awaiting_distribution'],
  awaiting_customer: ['in_progress', 'awaiting_internal', 'scheduled', 'resolved', 'closed', 'cancelled', 'awaiting_agent', 'awaiting_distribution', 'transfer_pending'],
  awaiting_internal: ['in_progress', 'awaiting_customer', 'scheduled', 'resolved', 'closed', 'cancelled', 'awaiting_agent', 'awaiting_distribution', 'transfer_pending'],
  transfer_pending: ['in_progress', 'awaiting_agent', 'awaiting_distribution', 'cancelled', 'closed'],
  scheduled: ['in_progress', 'awaiting_customer', 'awaiting_internal', 'resolved', 'closed', 'cancelled', 'awaiting_agent', 'awaiting_distribution'],
  resolved: ['reopened', 'closed'],
  closed: [],
  cancelled: [],
  reopened: ['in_progress', 'awaiting_agent', 'awaiting_distribution', 'awaiting_customer', 'awaiting_internal', 'resolved', 'closed', 'cancelled', 'transfer_pending', 'scheduled'],
};

export const canTransition = (from: TicketStatus, to: TicketStatus) => from === to || ALLOWED[from].includes(to);

@Injectable()
export class TicketStateService {
  constructor(private readonly prisma: PrismaService, private readonly sla: SlaService) {}

  /**
   * Altera o status registrando a linha do tempo e ajustando o SLA. Concorrência otimista via version.
   */
  async setStatus(tx: Tx, t: Ticket, to: TicketStatus, by: string | null, reason?: string | null, extra: Prisma.TicketUpdateInput = {}) {
    if (t.status === to && !Object.keys(extra).length) return t;
    if (!canTransition(t.status, to)) throw conflict(`Não é possível passar de "${t.status}" para "${to}".`, 'invalid_transition');
    const now = new Date();
    const data: Prisma.TicketUpdateInput = { ...extra, status: to, version: { increment: 1 } };
    if (to === 'resolved') data.resolvedAt = now;
    if (to === 'closed' || to === 'cancelled') data.closedAt = now;
    if (to === 'reopened') {
      data.resolvedAt = null;
      data.closedAt = null;
    }
    const r = await tx.ticket.updateMany({ where: { id: t.id, version: t.version }, data: data as Prisma.TicketUpdateManyMutationInput });
    if (r.count === 0) throw conflict('O protocolo foi alterado por outra pessoa. Atualize a tela e tente novamente.', 'stale');
    if (t.status !== to) {
      await tx.ticketStatusHistory.create({ data: { ticketId: t.id, fromStatus: t.status, toStatus: to, changedById: by, reason: reason ?? null } });
      await this.sla.onStatusChange(tx, { ...t, status: to }, to);
    }
    return tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
  }
}
