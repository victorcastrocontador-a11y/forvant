import type { Channel, MessageType } from '@prisma/client';
import type { Readable } from 'node:stream';

export interface InboundMessageEvent {
  kind: 'message';
  from: string; // wa_id (somente dígitos)
  profileName?: string;
  externalId: string;
  timestamp: Date;
  type: MessageType;
  text?: string;
  media?: { id: string; mimeType?: string; fileName?: string; caption?: string; dataBase64?: string };
  replyToExternalId?: string;
  raw?: unknown;
}

export interface InboundStatusEvent {
  kind: 'status';
  externalId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: Date;
  error?: string;
}

export type InboundEvent = InboundMessageEvent | InboundStatusEvent;

export interface OutboundMessage {
  to: string;
  type: 'text' | 'image' | 'document' | 'audio' | 'video' | 'template';
  text?: string;
  media?: { buffer: Buffer; mimeType: string; fileName: string; caption?: string };
  replyToExternalId?: string;
  template?: { name: string; language: string; params: string[] };
}

export interface TemplateInfo {
  name: string;
  language: string;
  category: string;
  status: string;
  components: unknown;
}

export class ProviderError extends Error {
  constructor(message: string, public readonly retryable: boolean, public readonly code?: string | number) {
    super(message);
  }
}

/** Abstração de canal (ARCHITECTURE.md §5). O domínio não conhece a Meta. */
export interface ChannelProvider {
  readonly kind: Channel['kind'];
  verifySignature(channel: Channel, rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhook(payload: unknown): { phoneNumberId?: string; events: InboundEvent[] };
  send(channel: Channel, msg: OutboundMessage): Promise<{ externalId: string }>;
  downloadMedia(channel: Channel, media: NonNullable<InboundMessageEvent['media']>): Promise<{ stream: Readable; mimeType: string; size?: number }>;
  listTemplates(channel: Channel): Promise<TemplateInfo[]>;
}
