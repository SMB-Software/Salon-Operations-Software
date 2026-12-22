import { Module } from '@nestjs/common';
import type { MessageChannel } from '@salon/shared';
import { AppConfigService } from '../../config/app-config.service.js';
import { CustomersModule } from '../customers/customers.module.js';
import { MAIL_TRANSPORT, type MailTransport } from '../mail/mail-transport.js';
import { AutomationsService } from './automations.service.js';
import { MessageContextReader } from './message-context.js';
import { MessagingWebhooksService } from './messaging-webhooks.service.js';
import { NotificationSender } from './notification-sender.js';
import { NotificationSettingsService } from './notification-settings.service.js';
import { MessagingPublicController, NotificationsController } from './notifications.controller.js';
import { NotificationsCrossTenant } from './notifications.cross-tenant.js';
import { NotificationsService } from './notifications.service.js';
import {
  ConsoleMessagingProvider,
  EmailMessagingProvider,
  MESSAGING_PROVIDERS,
  type MessagingProvider,
  MemoryMessagingProvider,
  NotifyLkSmsProvider,
  WhatsAppCloudProvider,
} from './providers/messaging-provider.js';
import { StaffNotificationsService } from './staff-notifications.service.js';
import { TemplatesService } from './templates.service.js';
import { messageLinkKey, UnsubscribeLinks } from './unsubscribe-links.js';

/**
 * Notifications (Phase 8): client messages (confirmations, reminders, change
 * and expiry notices, and the sending of campaign messages), templates per
 * locale, consent checks, providers behind the MessagingProvider port (SMS,
 * WhatsApp, email), delivery tracking (webhooks), and the staff inbox.
 *
 * Reacts to appointment events through the outbox and to schedules through
 * sweeps (JobsModule). Reads appointments, branches, packages, memberships and
 * stock as a read model (MessageContextReader). Depends on customers
 * (profiles, consent). Exports what marketing and others use to plan
 * messages and post staff notices.
 */
@Module({
  imports: [CustomersModule],
  controllers: [NotificationsController, MessagingPublicController],
  providers: [
    {
      provide: MESSAGING_PROVIDERS,
      inject: [AppConfigService, MAIL_TRANSPORT],
      useFactory: (config: AppConfigService, mail: MailTransport) => {
        const providers = new Map<MessageChannel, MessagingProvider>();
        switch (config.get('SMS_DRIVER')) {
          case 'console':
            providers.set('SMS', new ConsoleMessagingProvider('SMS'));
            break;
          case 'memory':
            providers.set('SMS', new MemoryMessagingProvider('SMS'));
            break;
          case 'notifylk':
            providers.set(
              'SMS',
              new NotifyLkSmsProvider({
                userId: config.get('NOTIFYLK_USER_ID')!,
                apiKey: config.get('NOTIFYLK_API_KEY')!,
                senderId: config.get('NOTIFYLK_SENDER_ID')!,
              }),
            );
            break;
          default:
            break;
        }
        switch (config.get('WHATSAPP_DRIVER')) {
          case 'console':
            providers.set('WHATSAPP', new ConsoleMessagingProvider('WHATSAPP'));
            break;
          case 'memory':
            providers.set('WHATSAPP', new MemoryMessagingProvider('WHATSAPP'));
            break;
          case 'cloud':
            providers.set(
              'WHATSAPP',
              new WhatsAppCloudProvider({
                phoneNumberId: config.get('WHATSAPP_PHONE_NUMBER_ID')!,
                accessToken: config.get('WHATSAPP_ACCESS_TOKEN')!,
                apiVersion: config.get('WHATSAPP_API_VERSION'),
              }),
            );
            break;
          default:
            break;
        }
        if (config.get('CLIENT_EMAIL_ENABLED')) {
          // Tests send email through a memory provider of its own, so suites
          // can read client emails apart from the staff mailbox.
          providers.set(
            'EMAIL',
            config.get('MAIL_TRANSPORT') === 'memory'
              ? new MemoryMessagingProvider('EMAIL')
              : new EmailMessagingProvider(mail),
          );
        }
        return providers;
      },
    },
    {
      provide: UnsubscribeLinks,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) =>
        new UnsubscribeLinks(
          messageLinkKey(config.get('MESSAGE_LINK_SECRET'), config.get('JWT_ACCESS_SECRET')),
          config.get('WEB_APP_URL'),
        ),
    },
    MessageContextReader,
    NotificationsCrossTenant,
    NotificationSettingsService,
    TemplatesService,
    NotificationsService,
    NotificationSender,
    StaffNotificationsService,
    AutomationsService,
    MessagingWebhooksService,
  ],
  exports: [
    NotificationsService,
    NotificationSender,
    NotificationSettingsService,
    StaffNotificationsService,
    MessageContextReader,
    UnsubscribeLinks,
    MESSAGING_PROVIDERS,
  ],
})
export class NotificationsModule {}
