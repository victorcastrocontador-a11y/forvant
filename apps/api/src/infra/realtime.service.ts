import { Injectable } from '@nestjs/common';
import { Emitter } from '@socket.io/redis-emitter';
import { redis } from './redis';

export interface TicketRoute {
  id: string;
  organizationId: string;
  currentDepartmentId: string | null;
  assigneeId: string | null;
}

/**
 * Publica eventos de tempo real via Redis (funciona a partir da api e do worker).
 * Os payloads são mínimos (ids): o cliente recarrega os dados pela API, que aplica as permissões.
 */
@Injectable()
export class RealtimeService {
  private emitter?: Emitter;
  readonly sent: { rooms: string[]; event: string; payload: unknown }[] = [];

  private get io(): Emitter {
    if (!this.emitter) this.emitter = new Emitter(redis());
    return this.emitter;
  }

  emit(rooms: string[], event: string, payload: unknown) {
    const unique = [...new Set(rooms)];
    if (process.env.QUEUE_INLINE === '1') {
      this.sent.push({ rooms: unique, event, payload });
      return;
    }
    if (!unique.length) return;
    this.io.to(unique).emit(event, payload);
  }

  static ticketRooms(t: TicketRoute, extra: (string | null | undefined)[] = []): string[] {
    const rooms = [`org:${t.organizationId}:all`];
    rooms.push(t.currentDepartmentId ? `dept:${t.currentDepartmentId}` : `org:${t.organizationId}:nodept`);
    if (t.assigneeId) rooms.push(`user:${t.assigneeId}`);
    for (const e of extra) if (e) rooms.push(e);
    return rooms;
  }

  ticket(t: TicketRoute, event = 'ticket.updated', extraRooms: (string | null | undefined)[] = [], data: Record<string, unknown> = {}) {
    this.emit(RealtimeService.ticketRooms(t, extraRooms), event, { ticketId: t.id, ...data });
  }

  user(userId: string, event: string, payload: unknown) {
    this.emit([`user:${userId}`], event, payload);
  }
}
