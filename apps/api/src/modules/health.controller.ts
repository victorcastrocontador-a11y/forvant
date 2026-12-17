import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../common/auth';
import { PrismaService } from '../infra/prisma.service';
import { redis } from '../infra/redis';
import { StorageService } from '../infra/storage.service';

@Controller()
export class HealthController {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }

  @Public()
  @Get('ready')
  async ready(@Res() res: Response) {
    const checks: Record<string, boolean> = {};
    checks.database = await this.prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
    checks.redis = await redis().ping().then((r) => r === 'PONG').catch(() => false);
    checks.storage = await this.storage.healthy();
    const ok = Object.values(checks).every(Boolean);
    res.status(ok ? 200 : 503).json({ ok, checks });
  }
}
