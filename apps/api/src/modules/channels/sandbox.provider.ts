import { Injectable } from '@nestjs/common';
import type { Channel } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ChannelProvider, InboundEvent, OutboundMessage, ProviderError, TemplateInfo } from './provider';

/**
 * Simulador de canal — SOMENTE desenvolvimento e testes automatizados.
 * Desabilitado em produção (config.sandboxEnabled). Não fala com a Meta.
 */
@Injectable()
export class SandboxProvider implements ChannelProvider {
  readonly kind = 'sandbox' as const;
  readonly outbox: { channelId: string; msg: OutboundMessage; externalId: string }[] = [];
  /** Permite simular falhas nos testes. */
  failNext: ProviderError | null = null;

  verifySignature(): boolean {
    return true;
  }

  parseWebhook(payload: any): { events: InboundEvent[] } {
    const events: InboundEvent[] = [];
    for (const m of payload?.messages ?? []) {
      events.push({
        kind: 'message',
        from: String(m.from).replace(/\D/g, ''),
        profileName: m.name,
        externalId: m.id ?? `sbx-in-${randomUUID()}`,
        timestamp: new Date(m.timestamp ?? Date.now()),
        type: m.type ?? 'text',
        text: m.text,
        media: m.media,
        replyToExternalId: m.replyTo,
      });
    }
    for (const s of payload?.statuses ?? []) {
      events.push({ kind: 'status', externalId: s.id, status: s.status, timestamp: new Date(s.timestamp ?? Date.now()), error: s.error });
    }
    return { events };
  }

  async send(channel: Channel, msg: OutboundMessage) {
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
    const externalId = `sbx-out-${randomUUID()}`;
    this.outbox.push({ channelId: channel.id, msg, externalId });
    if (this.outbox.length > 500) this.outbox.shift();
    return { externalId };
  }

  async downloadMedia(_c: Channel, media: { id: string; mimeType?: string; dataBase64?: string }) {
    const buf = Buffer.from(media.dataBase64 ?? '', 'base64');
    return { stream: Readable.from(buf), mimeType: media.mimeType ?? 'application/octet-stream', size: buf.length };
  }

  async listTemplates(): Promise<TemplateInfo[]> {
    return [
      { name: 'retomada_atendimento', language: 'pt_BR', category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: 'Olá {{1}}, retomamos o seu atendimento (protocolo {{2}}). Responda esta mensagem para continuar.' }] },
    ];
  }
}
