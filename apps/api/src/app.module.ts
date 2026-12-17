import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthGuard, SessionService } from './common/auth';
import { ProblemFilter } from './common/errors';
import { AuditService } from './infra/audit.service';
import { MailerService } from './infra/mailer.service';
import { PrismaService } from './infra/prisma.service';
import { QueuesService } from './infra/queues.service';
import { RealtimeService } from './infra/realtime.service';
import { StorageService } from './infra/storage.service';
import { AttachmentsController } from './modules/attachments/attachments.controller';
import { AttachmentsService } from './modules/attachments/attachments.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { ChannelsController } from './modules/channels/channels.controller';
import { ProvidersService } from './modules/channels/providers.service';
import { SandboxProvider } from './modules/channels/sandbox.provider';
import { WhatsAppCloudProvider } from './modules/channels/whatsapp-cloud.provider';
import { ContactsController } from './modules/contacts/contacts.controller';
import { DepartmentsController } from './modules/departments/departments.controller';
import { HealthController } from './modules/health.controller';
import { JobsProcessor } from './modules/jobs/jobs.processor';
import { MaintenanceService } from './modules/jobs/maintenance.service';
import { NotificationsService } from './modules/notifications/notifications.service';
import { OrgService } from './modules/org/org.service';
import { RealtimeGateway } from './modules/realtime/realtime.gateway';
import { ReportsController } from './modules/reports/reports.controller';
import { ReportsService } from './modules/reports/reports.service';
import { SettingsController } from './modules/settings/settings.controller';
import { AccessService } from './modules/tickets/access.service';
import { InboundService } from './modules/tickets/inbound.service';
import { MessagingService } from './modules/tickets/messaging.service';
import { NotesService } from './modules/tickets/notes.service';
import { RoutingService } from './modules/tickets/routing.service';
import { SlaService } from './modules/tickets/sla.service';
import { TicketStateService } from './modules/tickets/ticket-state.service';
import { TicketsController } from './modules/tickets/tickets.controller';
import { TicketsService } from './modules/tickets/tickets.service';
import { UsersController } from './modules/users/users.controller';
import { WebhooksController } from './modules/webhooks/webhooks.controller';

/** Serviços compartilhados pela api e pelo worker (monólito modular). */
export const CORE_PROVIDERS = [
  PrismaService, AuditService, StorageService, QueuesService, RealtimeService, MailerService, SessionService,
  OrgService, NotificationsService, WhatsAppCloudProvider, SandboxProvider, ProvidersService,
  AccessService, SlaService, TicketStateService, MessagingService, RoutingService, TicketsService, InboundService, NotesService,
  AttachmentsService, ReportsService, AuthService, MaintenanceService, JobsProcessor,
];

@Global()
@Module({ providers: CORE_PROVIDERS, exports: CORE_PROVIDERS })
export class CoreModule {}

@Module({
  imports: [CoreModule],
  controllers: [
    HealthController, AuthController, UsersController, DepartmentsController, ContactsController, TicketsController,
    AttachmentsController, WebhooksController, ChannelsController, SettingsController, ReportsController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ProblemFilter },
    RealtimeGateway,
  ],
})
export class AppModule {}

@Module({ imports: [CoreModule] })
export class WorkerModule {}
