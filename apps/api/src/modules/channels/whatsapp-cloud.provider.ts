import { Injectable } from '@nestjs/common';
import type { Channel, MessageType } from '@prisma/client';
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import { config } from '../../config';
import { decrypt, safeEqual } from '../../common/crypto';
import { ChannelProvider, InboundEvent, OutboundMessage, ProviderError, TemplateInfo } from './provider';

interface Creds {
  accessToken: string;
  appSecret?: string;
}

const MEDIA_HOSTS = /(^|\.)(fbsbx\.com|fbcdn\.net|whatsapp\.net|facebook\.com)$/i;
// erros da Graph API que valem nova tentativa
const RETRYABLE_CODES = new Set([1, 2, 4, 17, 80007, 130429, 131000, 131016, 131048, 131056, 133004]);

const TYPE_MAP: Record<string, MessageType> = {
  text: 'text', image: 'image', document: 'document', audio: 'audio', voice: 'audio', video: 'video', sticker: 'sticker',
  location: 'location', contacts: 'contacts', interactive: 'interactive', button: 'interactive', reaction: 'reaction',
};

/** WhatsApp Business Platform — Cloud API (Meta). */
@Injectable()
export class WhatsAppCloudProvider implements ChannelProvider {
  readonly kind = 'whatsapp_cloud' as const;

  private creds(channel: Channel): Creds {
    if (!channel.credentialsEnc) throw new ProviderError('Canal sem credenciais configuradas.', false);
    return JSON.parse(decrypt(channel.credentialsEnc)) as Creds;
  }

  private url(path: string) {
    const c = config();
    return `${c.WHATSAPP_GRAPH_BASE_URL}/${c.WHATSAPP_GRAPH_API_VERSION}/${path}`;
  }

  verifySignature(channel: Channel, rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean {
    const header = headers['x-hub-signature-256'];
    const sig = Array.isArray(header) ? header[0] : header;
    if (!sig || !sig.startsWith('sha256=')) return false;
    let secret: string | undefined;
    try {
      secret = this.creds(channel).appSecret;
    } catch {
      secret = undefined;
    }
    secret = secret || config().WHATSAPP_APP_SECRET;
    if (!secret) return false;
    const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
    return safeEqual(sig, expected);
  }

  parseWebhook(payload: any): { phoneNumberId?: string; events: InboundEvent[] } {
    const events: InboundEvent[] = [];
    let phoneNumberId: string | undefined;
    for (const entry of payload?.entry ?? []) {
      for (const change of entry?.changes ?? []) {
        const v = change?.value;
        if (!v) continue;
        phoneNumberId ??= v.metadata?.phone_number_id;
        const names = new Map<string, string>();
        for (const c of v.contacts ?? []) if (c?.wa_id) names.set(c.wa_id, c.profile?.name);
        for (const m of v.messages ?? []) {
          const type = TYPE_MAP[m.type] ?? 'unsupported';
          let text: string | undefined;
          let media: any;
          if (m.type === 'text') text = m.text?.body;
          else if (m.type === 'interactive') text = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title;
          else if (m.type === 'button') text = m.button?.text;
          else if (m.type === 'reaction') text = m.reaction?.emoji;
          else if (m.type === 'location') text = [m.location?.name, m.location?.address, `${m.location?.latitude},${m.location?.longitude}`].filter(Boolean).join(' — ');
          else if (m.type === 'contacts') text = (m.contacts ?? []).map((c: any) => `${c.name?.formatted_name ?? ''} ${(c.phones ?? []).map((p: any) => p.phone).join(', ')}`).join('\n');
          const mm = m.image ?? m.document ?? m.audio ?? m.voice ?? m.video ?? m.sticker;
          if (mm?.id) {
            media = { id: mm.id, mimeType: mm.mime_type, fileName: mm.filename, caption: mm.caption };
            text = mm.caption ?? text;
          }
          if (m.type === 'unsupported' || type === 'unsupported') text ??= '[mensagem não suportada pelo WhatsApp Cloud API]';
          events.push({
            kind: 'message',
            from: String(m.from),
            profileName: names.get(m.from),
            externalId: m.id,
            timestamp: new Date(Number(m.timestamp) * 1000 || Date.now()),
            type,
            text,
            media,
            replyToExternalId: m.context?.id,
          });
        }
        for (const s of v.statuses ?? []) {
          if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) continue;
          events.push({
            kind: 'status',
            externalId: s.id,
            status: s.status,
            timestamp: new Date(Number(s.timestamp) * 1000 || Date.now()),
            error: s.errors?.map((e: any) => `${e.code} ${e.title}${e.error_data?.details ? ': ' + e.error_data.details : ''}`).join('; '),
          });
        }
      }
    }
    return { phoneNumberId, events };
  }

  private async graph(channel: Channel, path: string, init: RequestInit = {}) {
    const { accessToken } = this.creds(channel);
    let res: Response;
    try {
      res = await fetch(this.url(path), {
        ...init,
        headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      throw new ProviderError(`Falha de rede com a Meta: ${(e as Error).message}`, true);
    }
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok || body?.error) {
      const code = body?.error?.code;
      const msg = body?.error?.error_user_msg || body?.error?.message || `HTTP ${res.status}`;
      const retryable = res.status >= 500 || res.status === 429 || RETRYABLE_CODES.has(Number(code));
      throw new ProviderError(`Meta: ${msg}${code ? ` (código ${code})` : ''}`, retryable, code);
    }
    return body;
  }

  private async uploadMedia(channel: Channel, media: NonNullable<OutboundMessage['media']>): Promise<string> {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', media.mimeType);
    form.append('file', new Blob([new Uint8Array(media.buffer)], { type: media.mimeType }), media.fileName);
    const r = await this.graph(channel, `${channel.externalPhoneId}/media`, { method: 'POST', body: form });
    return r.id as string;
  }

  async send(channel: Channel, msg: OutboundMessage): Promise<{ externalId: string }> {
    const payload: Record<string, unknown> = { messaging_product: 'whatsapp', recipient_type: 'individual', to: msg.to };
    if (msg.replyToExternalId) payload.context = { message_id: msg.replyToExternalId };
    if (msg.type === 'template' && msg.template) {
      payload.type = 'template';
      payload.template = {
        name: msg.template.name,
        language: { code: msg.template.language },
        components: msg.template.params.length ? [{ type: 'body', parameters: msg.template.params.map((t) => ({ type: 'text', text: t })) }] : [],
      };
    } else if (msg.type === 'text') {
      payload.type = 'text';
      payload.text = { body: msg.text ?? '', preview_url: false };
    } else if (msg.media) {
      const id = await this.uploadMedia(channel, msg.media);
      payload.type = msg.type;
      const obj: Record<string, unknown> = { id };
      if (msg.type !== 'audio' && msg.media.caption) obj.caption = msg.media.caption;
      if (msg.type === 'document') obj.filename = msg.media.fileName;
      payload[msg.type] = obj;
    } else {
      throw new ProviderError('Mensagem sem conteúdo.', false);
    }
    const r = await this.graph(channel, `${channel.externalPhoneId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const externalId = r?.messages?.[0]?.id;
    if (!externalId) throw new ProviderError('Resposta da Meta sem id de mensagem.', true);
    return { externalId };
  }

  async downloadMedia(channel: Channel, media: { id: string; mimeType?: string }) {
    const info = await this.graph(channel, encodeURIComponent(media.id));
    const url = new URL(info.url);
    if (url.protocol !== 'https:' || !MEDIA_HOSTS.test(url.hostname)) throw new ProviderError('Host de mídia não permitido.', false);
    const { accessToken } = this.creds(channel);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(120_000) });
    if (!res.ok || !res.body) throw new ProviderError(`Falha ao baixar mídia (HTTP ${res.status}).`, res.status >= 500 || res.status === 429);
    return {
      stream: Readable.fromWeb(res.body as any),
      mimeType: info.mime_type ?? media.mimeType ?? 'application/octet-stream',
      size: info.file_size,
    };
  }

  async listTemplates(channel: Channel): Promise<TemplateInfo[]> {
    if (!channel.wabaId) throw new ProviderError('Informe o WABA ID do canal.', false);
    const out: TemplateInfo[] = [];
    let path: string | null = `${channel.wabaId}/message_templates?limit=100`;
    while (path) {
      const r: any = await this.graph(channel, path);
      for (const t of r.data ?? []) out.push({ name: t.name, language: t.language, category: t.category, status: t.status, components: t.components ?? [] });
      const next: string | undefined = r.paging?.next;
      path = next ? next.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+\//, '') : null;
    }
    return out;
  }
}
