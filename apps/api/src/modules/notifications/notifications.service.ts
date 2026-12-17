import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { RealtimeService } from '../../infra/realtime.service';

export interface NotifyInput {
  organizationId: string;
  userIds: string[];
  type: string;
  title: string;
  body?: string;
  ticketId?: string | null;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeService) {}

  async notify(n: NotifyInput, tx?: Tx) {
    const ids = [...new Set(n.userIds.filter(Boolean))];
    if (!ids.length) return;
    const db = tx ?? this.prisma;
    await db.notification.createMany({
      data: ids.map((userId) => ({ organizationId: n.organizationId, userId, type: n.type, title: n.title, body: n.body, ticketId: n.ticketId ?? null })),
    });
    for (const id of ids) this.rt.user(id, 'notification.created', { type: n.type, title: n.title, body: n.body, ticketId: n.ticketId });
  }

  async supervisorsOf(departmentId: string | null | undefined): Promise<string[]> {
    if (!departmentId) return [];
    const rows = await this.prisma.departmentUser.findMany({
      where: { departmentId, isSupervisor: true, user: { active: true } },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }
}
