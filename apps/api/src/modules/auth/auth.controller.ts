import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AllowPartial, clearSessionCookie, CurrentUser, Ctx, Public, RequestCtx, setSessionCookie, AuthUser } from '../../common/auth';
import { zp } from '../../common/zod';
import { AppError } from '../../common/errors';
import { AuthService } from './auth.service';

const Login = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });
const Code = z.object({ code: z.string().min(6).max(20) });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body(zp(Login)) b: z.infer<typeof Login>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.login(b.email, b.password, req.ip, req.headers['user-agent']);
    setSessionCookie(res, r.token);
    return { mfaRequired: r.mfaRequired };
  }

  @AllowPartial()
  @Post('2fa/verify')
  @HttpCode(200)
  async verify(@Body(zp(Code)) b: z.infer<typeof Code>, @RequestCtx() ctx: Ctx, @Res({ passthrough: true }) res: Response) {
    setSessionCookie(res, await this.auth.verifyMfa(ctx, b.code));
    return { ok: true };
  }

  @AllowPartial()
  @Post('2fa/setup')
  setup(@RequestCtx() ctx: Ctx) {
    if (!ctx.user.mfaVerified) throw new AppError(401, 'Confirme o código de verificação em duas etapas.', 'mfa_required');
    return this.auth.setupMfa(ctx);
  }

  @AllowPartial()
  @Post('2fa/enable')
  @HttpCode(200)
  enable(@Body(zp(Code)) b: z.infer<typeof Code>, @RequestCtx() ctx: Ctx) {
    return this.auth.enableMfa(ctx, b.code);
  }

  @Post('2fa/disable')
  @HttpCode(200)
  disable(@Body(zp(z.object({ password: z.string().min(1) }))) b: { password: string }, @RequestCtx() ctx: Ctx) {
    return this.auth.disableMfa(ctx, b.password);
  }

  @AllowPartial()
  @Post('logout')
  @HttpCode(200)
  async logout(@RequestCtx() ctx: Ctx, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(ctx);
    clearSessionCookie(res);
    return { ok: true };
  }

  @AllowPartial()
  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.auth.me(u);
  }

  @AllowPartial()
  @Post('password/change')
  @HttpCode(200)
  change(@Body(zp(z.object({ current: z.string().min(1), next: z.string().min(1).max(200) }))) b: { current: string; next: string }, @RequestCtx() ctx: Ctx) {
    if (!ctx.user.mfaVerified) throw new AppError(401, 'Confirme o código de verificação em duas etapas.', 'mfa_required');
    return this.auth.changePassword(ctx, b.current, b.next);
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(200)
  forgot(@Body(zp(z.object({ email: z.string().email() }))) b: { email: string }, @Req() req: Request) {
    return this.auth.forgot(b.email, req.ip);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(200)
  reset(@Body(zp(z.object({ token: z.string().min(10), password: z.string().min(1).max(200) }))) b: { token: string; password: string }) {
    return this.auth.reset(b.token, b.password);
  }

  @Get('sessions')
  sessions(@CurrentUser() u: AuthUser) {
    return this.auth.sessionsOf(u);
  }

  @Delete('sessions/:id')
  revoke(@Param('id') id: string, @RequestCtx() ctx: Ctx) {
    return this.auth.revokeSession(ctx, id);
  }
}
