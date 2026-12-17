import { Injectable } from '@nestjs/common';
import { QueueName } from '../../infra/queues.service';
import { InboundService } from '../tickets/inbound.service';
import { MessagingService } from '../tickets/messaging.service';
import { MaintenanceService } from './maintenance.service';

/** Roteia jobs das filas para os serviços. final=true na última tentativa. */
@Injectable()
export class JobsProcessor {
  constructor(
    private readonly inbound: InboundService,
    private readonly messaging: MessagingService,
    private readonly maintenance: MaintenanceService,
  ) {}

  async handle(queue: QueueName, name: string, data: any, final = false) {
    switch (queue) {
      case 'inbound':
        return this.inbound.processEvent(data.eventId, final);
      case 'outbound':
        return this.messaging.processOutbound(data.messageId, final);
      case 'media':
        return this.inbound.processMedia(data.attachmentId, final);
      case 'maintenance':
        if (name === 'minute') return this.maintenance.everyMinute();
        if (name === 'retention') return this.maintenance.retention();
        return;
    }
  }
}
