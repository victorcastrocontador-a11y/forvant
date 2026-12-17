import { Injectable } from '@nestjs/common';
import { Prisma, Ticket } from '@prisma/client';
import { AuthUser } from '../../common/auth';
import { forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../infra/prisma.service';
import { OrgService } from '../org/org.service';

type TicketLike = Pick<Ticket, 'id' | 'organizationId' | 'currentDepartmentId' | 'assigneeId'>;

/**
 * Ponto único de decisão de acesso a protocolos (SECURITY.md §3).
 * Usado por REST, WebSocket, arquivos e exportações.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService, private readonly org: OrgService) {}

  readAll(u: AuthUser) {
    return u.permissions.has('ticket.read_all') || u.permissions.has('ticket.manage_all');
  }

  async isDefaultDeptMember(u: AuthUser) {
    const d = await this.org.defaultDepartment(u.organizationId);
    return !!d && u.departmentIds.includes(d.id);
  }

  /** Filtro Prisma com os protocolos visíveis ao usuário. */
  async scope(u: AuthUser): Promise<Prisma.TicketWhereInput> {
    const base: Prisma.TicketWhereInput = { organizationId: u.organizationId };
    if (this.readAll(u)) return base;
    const or: Prisma.TicketWhereInput[] = [{ assigneeId: u.id }, { notes: { some: { mentions: { has: u.id } } } }];
    if (u.departmentIds.length) or.push({ currentDepartmentId: { in: u.departmentIds } });
    if (await this.isDefaultDeptMember(u)) or.push({ currentDepartmentId: null });
    return { ...base, OR: or };
  }

  async canRead(u: AuthUser, t: TicketLike): Promise<boolean> {
    if (t.organizationId !== u.organizationId) return false;
    if (this.readAll(u) || t.assigneeId === u.id) return true;
    if (t.currentDepartmentId && u.departmentIds.includes(t.currentDepartmentId)) return true;
    if (!t.currentDepartmentId && (await this.isDefaultDeptMember(u))) return true;
    const mentioned = await this.prisma.internalNote.count({ where: { ticketId: t.id, mentions: { has: u.id }, deletedAt: null } });
    return mentioned > 0;
  }

  /** Supervisor do departamento do protocolo (ou administrador). */
  supervises(u: AuthUser, departmentId: string | null) {
    if (u.permissions.has('ticket.manage_all')) return true;
    return !!departmentId && u.supervisedDepartmentIds.includes(departmentId);
  }

  canReply(u: AuthUser, t: TicketLike) {
    if (t.assigneeId === u.id && u.permissions.has('ticket.reply')) return true;
    return u.permissions.has('ticket.intervene') && this.supervises(u, t.currentDepartmentId);
  }

  canManage(u: AuthUser, t: TicketLike) {
    if (t.assigneeId === u.id && u.permissions.has('ticket.reply')) return true;
    return this.supervises(u, t.currentDepartmentId) && (u.permissions.has('ticket.assign') || u.permissions.has('ticket.manage_all'));
  }

  /** Carrega o protocolo verificando leitura. Sem acesso → 404 (não revela existência). */
  async ticketFor(u: AuthUser, id: string) {
    const t = await this.prisma.ticket.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!t || !(await this.canRead(u, t))) throw notFound('Protocolo');
    return t;
  }

  async ticketForReply(u: AuthUser, id: string) {
    const t = await this.ticketFor(u, id);
    if (!this.canReply(u, t)) {
      throw forbidden(t.assigneeId ? 'Somente o responsável atual pode responder este protocolo.' : 'Assuma o protocolo antes de responder.');
    }
    return t;
  }

  async ticketForManage(u: AuthUser, id: string) {
    const t = await this.ticketFor(u, id);
    if (!this.canManage(u, t)) throw forbidden('Somente o responsável, o supervisor do departamento ou o administrador podem alterar este protocolo.');
    return t;
  }
}
