import { Injectable } from '@nestjs/common';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { AuthUser, Ctx, SessionService } from '../../common/auth';
import { decrypt, encrypt, randomToken, sha256 } from '../../common/crypto';
import { AppError, badRequest } from '../../common/errors';
import { assertStrongPassword, hashPassword, verifyPassword } from '../../common/password';
import { config } from '../../config';
import { AuditService } from '../../infra/audit.service';
import { MailerService } from '../../infra/mailer.service';
import { PrismaService } from '../../infra/prisma.service';
import { redis } from '../../infra/redis';
import { RealtimeService } from '../../infra/realtime.service';

authenticator.options = { window: 1 };
const LOCK_AFTER = 10;
const LOCK_MINUTES = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly mailer: MailerService,
    private readonly rt: RealtimeService,
  ) {}

  private async rateLimit(key: string, max: number, windowSec: number) {
    const k = `rl:${key}`;
    const n = await redis().incr(k);
    if (n === 1) await redis().expire(k, windowSec);
    if (n > max) throw new AppError(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.', 'rate_limited');
  }

  async login(email: string, password: string, ip?: string, ua?: string) {
    const max = config().RATE_LIMIT_LOGIN_PER_15MIN;
    await this.rateLimit(`login:ip:${ip}`, max * 3, 900);
    await this.rateLimit(`login:email:${email.toLowerCase()}`, max, 900);
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    const invalid = new AppError(401, 'E-mail ou senha inválidos.', 'invalid_credentials');
    if (!user) {
      await verifyPassword('$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$dW5rbm93bg', password); // tempo constante
      throw invalid;
    }
    if (!user.active) throw invalid;
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(423, 'Conta temporariamente bloqueada por tentativas inválidas. Tente mais tarde.', 'locked');
    }
    if (!(await verifyPassword(user.passwordHash, password))) {
      const failed = user.failedLogins + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: failed >= LOCK_AFTER ? 0 : failed, lockedUntil: failed >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60_000) : undefined },
      });
      await this.audit.log({ organizationId: user.organizationId, actorUserId: user.id, action: failed >= LOCK_AFTER ? 'auth.locked' : 'auth.login_failed', entityType: 'user', entityId: user.id, ip, userAgent: ua });
      throw invalid;
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    const { token } = await this.sessions.create(user.id, !user.totpEnabled, ip, ua);
    await this.audit.log({ organizationId: user.organizationId, actorUserId: user.id, action: 'auth.login', entityType: 'user', entityId: user.id, ip, userAgent: ua });
    return { token, mfaRequired: user.totpEnabled };
  }

  /** Confirma o 2FA e troca o token da sessão (evita fixação de sessão). */
  async verifyMfa(ctx: Ctx, code: string) {
    await this.rateLimit(`mfa:${ctx.user.id}`, 10, 900);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
    if (!user.totpEnabled || !user.totpSecretEnc) throw badRequest('Verificação em duas etapas não está ativa.');
    const clean = code.replace(/\s/g, '');
    let ok = authenticator.check(clean, decrypt(user.totpSecretEnc));
    if (!ok) {
      const h = sha256(clean.toUpperCase());
      if (user.recoveryCodes.includes(h)) {
        ok = true;
        await this.prisma.user.update({ where: { id: user.id }, data: { recoveryCodes: user.recoveryCodes.filter((c) => c !== h) } });
        await this.audit.fromCtx(ctx, 'auth.recovery_code_used', 'user', user.id);
      }
    }
    if (!ok) {
      await this.audit.fromCtx(ctx, 'auth.mfa_failed', 'user', user.id);
      throw new AppError(401, 'Código inválido.', 'invalid_code');
    }
    await this.sessions.revoke(ctx.user.sessionId);
    const { token } = await this.sessions.create(user.id, true, ctx.ip, ctx.userAgent);
    await this.audit.fromCtx(ctx, 'auth.mfa_verified', 'user', user.id);
    return token;
  }

  async setupMfa(ctx: Ctx) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id }, include: { organization: true } });
    if (user.totpEnabled) throw badRequest('A verificação em duas etapas já está ativa.');
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: encrypt(secret) } });
    const otpauth = authenticator.keyuri(user.email, user.organization.name, secret);
    return { secret, otpauth, qr: await QRCode.toDataURL(otpauth) };
  }

  async enableMfa(ctx: Ctx, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
    if (!user.totpSecretEnc) throw badRequest('Inicie a configuração novamente.');
    if (!authenticator.check(code.replace(/\s/g, ''), decrypt(user.totpSecretEnc))) throw new AppError(400, 'Código inválido. Confira o horário do celular.', 'invalid_code');
    const codes = Array.from({ length: 10 }, () => randomToken(6).replace(/[-_]/g, 'X').slice(0, 8).toUpperCase());
    await this.prisma.user.update({ where: { id: user.id }, data: { totpEnabled: true, recoveryCodes: codes.map((c) => sha256(c)) } });
    await this.prisma.session.update({ where: { id: ctx.user.sessionId }, data: { mfaVerified: true } });
    await this.audit.fromCtx(ctx, 'auth.mfa_enabled', 'user', user.id);
    return { recoveryCodes: codes };
  }

  async disableMfa(ctx: Ctx, password: string) {
    if (ctx.user.mfaSetupRequired || ['admin', 'supervisor', 'auditor'].includes(ctx.user.roleKey)) {
      throw badRequest('Seu perfil exige verificação em duas etapas.');
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
    if (!(await verifyPassword(user.passwordHash, password))) throw new AppError(401, 'Senha incorreta.', 'invalid_credentials');
    await this.prisma.user.update({ where: { id: user.id }, data: { totpEnabled: false, totpSecretEnc: null, recoveryCodes: [] } });
    await this.audit.fromCtx(ctx, 'auth.mfa_disabled', 'user', user.id);
    return { ok: true };
  }

  async changePassword(ctx: Ctx, current: string, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
    if (!(await verifyPassword(user.passwordHash, current))) throw new AppError(401, 'Senha atual incorreta.', 'invalid_credentials');
    assertStrongPassword(next);
    if (current === next) throw badRequest('A nova senha deve ser diferente da atual.');
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
    await this.sessions.revokeAll(user.id, ctx.user.sessionId);
    await this.audit.fromCtx(ctx, 'auth.password_changed', 'user', user.id);
    return { ok: true };
  }

  async forgot(email: string, ip?: string) {
    await this.rateLimit(`forgot:${ip}`, 5, 900);
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (user?.active) {
      const token = randomToken(32);
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordResetHash: sha256(token), passwordResetExpires: new Date(Date.now() + 30 * 60_000) } });
      const link = `${config().APP_URL}/redefinir-senha?token=${token}`;
      await this.mailer.send(user.email, 'Redefinição de senha — FORVANT Atendimento', `Olá, ${user.displayName}.\n\nPara definir uma nova senha, acesse (válido por 30 minutos):\n${link}\n\nSe você não solicitou, ignore este e-mail.`).catch(() => false);
      await this.audit.log({ organizationId: user.organizationId, actorUserId: user.id, action: 'auth.password_reset_requested', entityType: 'user', entityId: user.id, ip });
    }
    return { ok: true }; // resposta idêntica para e-mail existente ou não
  }

  async reset(token: string, password: string) {
    assertStrongPassword(password);
    const user = await this.prisma.user.findUnique({ where: { passwordResetHash: sha256(token) } });
    if (!user || !user.passwordResetExpires || user.passwordResetExpires < new Date()) throw badRequest('Link inválido ou expirado.');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(password), passwordResetHash: null, passwordResetExpires: null, mustChangePassword: false, failedLogins: 0, lockedUntil: null },
    });
    await this.sessions.revokeAll(user.id);
    await this.audit.log({ organizationId: user.organizationId, actorUserId: user.id, action: 'auth.password_reset', entityType: 'user', entityId: user.id });
    return { ok: true };
  }

  async logout(ctx: Ctx) {
    await this.sessions.revoke(ctx.user.sessionId);
    await this.audit.fromCtx(ctx, 'auth.logout', 'user', ctx.user.id);
  }

  me(u: AuthUser) {
    return {
      id: u.id,
      organizationId: u.organizationId,
      fullName: u.fullName,
      displayName: u.displayName,
      email: u.email,
      role: { key: u.roleKey, name: u.roleName },
      permissions: [...u.permissions].sort(),
      departmentIds: u.departmentIds,
      supervisedDepartmentIds: u.supervisedDepartmentIds,
      mfaVerified: u.mfaVerified,
      mfaSetupRequired: u.mfaSetupRequired,
      mustChangePassword: u.mustChangePassword,
      timezone: u.timezone,
    };
  }

  async sessionsOf(u: AuthUser) {
    const rows = await this.prisma.session.findMany({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: 'desc' } });
    return rows.map((s) => ({ id: s.id, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s.id === u.sessionId }));
  }

  async revokeSession(ctx: Ctx, id: string) {
    await this.prisma.session.updateMany({ where: { id, userId: ctx.user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    this.rt.user(ctx.user.id, 'session.revoked', { sessionId: id });
    await this.audit.fromCtx(ctx, 'auth.session_revoked', 'session', id);
    return { ok: true };
  }
}
