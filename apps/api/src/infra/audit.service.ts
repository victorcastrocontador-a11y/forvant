import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Ctx } from '../common/auth';
import { sha256 } from '../common/crypto';
import { PrismaService, Tx } from './prisma.service';

export interface AuditEntry {
  organizationId: string | null;
  actorUserId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string | null;
  data?: unknown;
  ip?: string;
  userAgent?: string;
}

/** Trilha de auditoria somente inserção, com encadeamento de hash (prev_hash → hash). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: Tx) {
    const run = async (t: Tx) => {
      // serializa a cadeia por organização
      await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'audit:' + (entry.organizationId ?? 'global')}))`;
      const last = await t.auditLog.findFirst({
        where: { organizationId: entry.organizationId },
        orderBy: { id: 'desc' },
        select: { hash: true },
      });
      const createdAt = new Date();
      const data = entry.data === undefined ? undefined : (JSON.parse(JSON.stringify(entry.data)) as Prisma.InputJsonValue);
      const hash = sha256(
        JSON.stringify([last?.hash ?? null, entry.organizationId, entry.actorUserId ?? null, entry.action, entry.entityType ?? null, entry.entityId ?? null, data ?? null, createdAt.toISOString()]),
      );
      await t.auditLog.create({
        data: {
          organizationId: entry.organizationId,
          actorUserId: entry.actorUserId ?? null,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          data,
          ip: entry.ip,
          userAgent: entry.userAgent?.slice(0, 300),
          prevHash: last?.hash ?? null,
          hash,
          createdAt,
        },
      });
    };
    if (tx) return run(tx);
    return this.prisma.$transaction(run);
  }

  fromCtx(ctx: Ctx, action: string, entityType?: string, entityId?: string | null, data?: unknown, tx?: Tx) {
    return this.log(
      { organizationId: ctx.user.organizationId, actorUserId: ctx.user.id, action, entityType, entityId, data, ip: ctx.ip, userAgent: ctx.userAgent },
      tx,
    );
  }
}
