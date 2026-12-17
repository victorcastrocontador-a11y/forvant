import { CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { config } from '../config';
import { PrismaService } from '../infra/prisma.service';
import { randomToken, sha256 } from './crypto';
import { AppError } from './errors';
import { DEFAULT_MFA_ROLES, effectivePermissions, Permission } from './permissions';

export interface AuthUser {
  id: string;
  organizationId: string;
  timezone: string;
  fullName: string;
  displayName: string;
  email: string;
  roleKey: string;
  roleName: string;
  permissions: Set<string>;
  departmentIds: string[];
  supervisedDepartmentIds: string[];
  sessionId: string;
  mfaVerified: boolean;
  mfaSetupRequired: boolean;
  /** O perfil do usuário exige 2FA (configuração da organização). */
  mfaRequired: boolean;
  mustChangePassword: boolean;
}

export interface Ctx {
  user: AuthUser;
  ip?: string;
  userAgent?: string;
}

export const IS_PUBLIC = 'fvt:public';
export const PARTIAL_OK = 'fvt:partial';
export const NO_CSRF = 'fvt:nocsrf';
export const PERMS = 'fvt:perms';

/** Rota sem login. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Rota acessível antes de concluir o 2FA / troca de senha obrigatória. */
export const AllowPartial = () => SetMetadata(PARTIAL_OK, true);
/** Rota chamada por terceiros (webhooks), sem cabeçalho anti-CSRF. */
export const NoCsrf = () => SetMetadata(NO_CSRF, true);
/** Exige todas as permissões listadas. */
export const Perms = (...p: Permission[]) => SetMetadata(PERMS, p);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user);
export const RequestCtx = createParamDecorator((_: unknown, ctx: ExecutionContext): Ctx => {
  const req = ctx.switchToHttp().getRequest<Request & { user: AuthUser }>();
  return { user: req.user, ip: req.ip, userAgent: req.headers['user-agent'] };
});

export const sessionCookieName = () => (config().cookieSecure ? '__Host-fvt_session' : 'fvt_session');

export function setSessionCookie(res: Response, token: string) {
  res.cookie(sessionCookieName(), token, {
    httpOnly: true,
    secure: config().cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: config().SESSION_ABSOLUTE_TIMEOUT_DAYS * 86400_000,
  });
}
export function clearSessionCookie(res: Response) {
  res.clearCookie(sessionCookieName(), { path: '/', secure: config().cookieSecure, sameSite: 'lax', httpOnly: true });
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, mfaVerified: boolean, ip?: string, userAgent?: string) {
    const token = randomToken(32);
    const session = await this.prisma.session.create({
      data: {
        userId,
        tokenHash: sha256(token),
        mfaVerified,
        ip,
        userAgent: userAgent?.slice(0, 300),
        expiresAt: new Date(Date.now() + config().SESSION_ABSOLUTE_TIMEOUT_DAYS * 86400_000),
      },
    });
    return { token, session };
  }

  /** Resolve o token do cookie em usuário autenticado. Retorna null se inválido/expirado/revogado. */
  async resolve(token: string | undefined): Promise<AuthUser | null> {
    if (!token) return null;
    const s = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        user: { include: { role: true, organization: true, departments: true } },
      },
    });
    if (!s || s.revokedAt || s.expiresAt < new Date()) return null;
    const idleMs = config().SESSION_IDLE_TIMEOUT_MINUTES * 60_000;
    if (Date.now() - s.lastSeenAt.getTime() > idleMs) return null;
    const u = s.user;
    if (!u.active) return null;
    if (Date.now() - s.lastSeenAt.getTime() > 60_000) {
      await this.prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
    }
    const orgSettings = (u.organization.settings ?? {}) as { mfaRequiredRoles?: string[] };
    const mfaRoles = orgSettings.mfaRequiredRoles ?? DEFAULT_MFA_ROLES;
    return {
      id: u.id,
      organizationId: u.organizationId,
      timezone: u.organization.timezone,
      fullName: u.fullName,
      displayName: u.displayName,
      email: u.email,
      roleKey: u.role.key,
      roleName: u.role.name,
      permissions: effectivePermissions(u.role.permissions, u.extraPermissions, u.deniedPermissions),
      departmentIds: u.departments.map((d) => d.departmentId),
      supervisedDepartmentIds: u.departments.filter((d) => d.isSupervisor).map((d) => d.departmentId),
      sessionId: s.id,
      mfaVerified: s.mfaVerified,
      mfaSetupRequired: !u.totpEnabled && mfaRoles.includes(u.role.key),
      mfaRequired: mfaRoles.includes(u.role.key),
      mustChangePassword: u.mustChangePassword,
    };
  }

  async revoke(sessionId: string) {
    await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeAll(userId: string, exceptSessionId?: string) {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date() },
    });
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly sessions: SessionService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
    const noCsrf = this.reflector.getAllAndOverride<boolean>(NO_CSRF, targets);

    // Anti-CSRF: escrita exige cabeçalho customizado (força preflight CORS) — ver SECURITY.md
    if (!noCsrf && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'fvt') {
      throw new AppError(403, 'Requisição recusada (CSRF).', 'csrf');
    }

    const user = await this.sessions.resolve(readCookie(req.headers.cookie, sessionCookieName()));
    if (user) req.user = user;
    if (isPublic) return true;
    if (!user) throw new AppError(401, 'Sessão expirada. Entre novamente.', 'unauthenticated');

    const partialOk = this.reflector.getAllAndOverride<boolean>(PARTIAL_OK, targets);
    if (!partialOk) {
      if (!user.mfaVerified) throw new AppError(401, 'Confirme o código de verificação em duas etapas.', 'mfa_required');
      if (user.mfaSetupRequired) throw new AppError(403, 'Ative a verificação em duas etapas para continuar.', 'mfa_setup_required');
      if (user.mustChangePassword) throw new AppError(403, 'Defina uma nova senha para continuar.', 'password_change_required');
    }

    const perms = this.reflector.getAllAndOverride<Permission[]>(PERMS, targets) ?? [];
    for (const p of perms) {
      if (!user.permissions.has(p)) throw new AppError(403, 'Você não tem permissão para esta ação.', 'forbidden');
    }
    return true;
  }
}
