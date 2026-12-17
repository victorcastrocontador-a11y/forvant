import { Injectable } from '@nestjs/common';
import type { Channel } from '@prisma/client';
import { config } from '../../config';
import { ChannelProvider, ProviderError } from './provider';
import { SandboxProvider } from './sandbox.provider';
import { WhatsAppCloudProvider } from './whatsapp-cloud.provider';

@Injectable()
export class ProvidersService {
  constructor(readonly cloud: WhatsAppCloudProvider, readonly sandbox: SandboxProvider) {}

  for(channel: Pick<Channel, 'kind'>): ChannelProvider {
    if (channel.kind === 'whatsapp_cloud') return this.cloud;
    if (channel.kind === 'sandbox') {
      if (!config().sandboxEnabled) throw new ProviderError('Simulador desabilitado neste ambiente.', false);
      return this.sandbox;
    }
    throw new ProviderError(`Canal não suportado: ${channel.kind}`, false);
  }
}
