import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { NoCsrf, Public } from '../../common/auth';
import { safeEqual } from '../../common/crypto';
import { PrismaService } from '../../infra/prisma.service';
import { InboundService } from '../tickets/inbound.service';

@ApiTags('webhooks')
@Controller('webhooks/whatsapp')
export class WebhooksController {
  constructor(private readonly inbound: InboundService, private readonly prisma: PrismaService) {}

  /** Verificação do webhook pela Meta (hub.challenge). */
  @Public()
  @Get(':key')
  async verify(@Param('key') key: string, @Query() q: Record<string, string>, @Res() res: Response) {
    const ch = await this.prisma.channel.findUnique({ where: { webhookKey: key } });
    if (ch && q['hub.mode'] === 'subscribe' && safeEqual(q['hub.verify_token'] ?? '', ch.verifyToken)) {
      res.status(200).type('text/plain').send(q['hub.challenge'] ?? '');
      return;
    }
    res.status(403).send('forbidden');
  }

  @Public()
  @NoCsrf()
  @Post(':key')
  @HttpCode(200)
  async receive(@Param('key') key: string, @Req() req: Request & { rawBody?: Buffer }, @Body() body: unknown) {
    await this.inbound.receive(key, req.rawBody, req.headers, body);
    return { ok: true };
  }
}
