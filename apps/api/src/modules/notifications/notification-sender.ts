import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { localDate, type MessageChannel, type SkipReason } from '@salon/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Notification, NotificationStatus, Prisma } from '../../generated/prisma/client.js';
import { CustomersService } from '../customers/customers.service.js';
import { JOB_QUEUE, type JobQueue } from '../jobs/job-queue.js';
import { JobsService } from '../jobs/jobs.service.js';
import { MessageContextReader } from './message-context.js';
import { NotificationsCrossTenant } from './notifications.cross-tenant.js';
import { SEND_JOB } from './notifications.service.js';
import {
  MESSAGING_PROVIDERS,
  type MessagingProvider,
  type MessagingProviders,
  type OutgoingMessage,
  ProviderError,
} from './providers/messaging-provider.js';
import { StaffNotificationsService } from './staff-notifications.service.js';

type Tx = Prisma.TransactionClient;

/** Provider calls per message before it is marked FAILED. */
export const MAX_SEND_ATTEMPTS = 5;
/** Wait before the next attempt: 1, 2, 4, 8 minutes. */
export const retryDelayMs = (attempt: number): number => 60_000 * 2 ** (attempt - 1);

export type SendOutcome = 'sent' | 'retry' | 'failed' | 'skipped' | 'cancelled' | 'noop';

/** Told when a campaign message reaches a final status (marketing completes campaigns). */
export type CampaignMessageListener = (
  tx: Tx,
  tenantId: string,
  campaignId: string,
) => Promise<void>;

const APPOINTMENT_EVENTS_NEEDING_BOOKING = [
  'appointment.confirmation',
  'appointment.reminder',
  'appointment.rescheduled',
];

/**
 * Sends one message (the `notification.send` job), idempotently:
 *
 *  1. In the business's transaction, lock the message. Anything but PENDING
 *     means another attempt ran or it was withdrawn: stop (so a job that runs
 *     twice sends once). Check it is still wanted (the appointment still
 *     stands, the campaign still runs) and that consent still holds; mark it
 *     SENDING (the consent trigger checks again).
 *  2. Call the provider, outside any transaction.
 *  3. Record SENT, or a retry with backoff (outage, rate limit), or FAILED.
 *
 * A worker that stops during step 2 leaves the message SENDING; the recovery
 * task marks it FAILED ("outcome unknown") rather than risk a second copy.
 */
@Injectable()
export class NotificationSender implements OnModuleInit {
  private readonly logger = new Logger('Messages');
  private campaignListener: CampaignMessageListener | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly customers: CustomersService,
    private readonly context: MessageContextReader,
    private readonly staff: StaffNotificationsService,
    private readonly crossTenant: NotificationsCrossTenant,
    private readonly jobs: JobsService,
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(MESSAGING_PROVIDERS) private readonly providers: MessagingProviders,
  ) {}

  onModuleInit(): void {
    this.queue.handle(SEND_JOB, async (data) => {
      await this.send(String(data.tenantId), String(data.notificationId));
    });
    this.jobs.registerTask({
      name: 'notifications-recover',
      everyMs: 60_000,
      run: () => this.recover(),
    });
  }

  onCampaignMessageFinal(listener: CampaignMessageListener): void {
    this.campaignListener = listener;
  }

  async send(tenantId: string, id: string): Promise<SendOutcome> {
    const claim = await this.prisma.withTenant(tenantId, (tx) => this.claim(tx, tenantId, id));
    if (typeof claim === 'string') return claim;
    const { row, provider } = claim;

    let providerMessageId: string | null = null;
    let failure: ProviderError | null = null;
    try {
      ({ providerMessageId } = await provider.send(toOutgoing(row)));
    } catch (error) {
      failure =
        error instanceof ProviderError
          ? error
          : new ProviderError((error as Error).message, true, 'UNEXPECTED');
    }

    const outcome = await this.prisma.withTenant(tenantId, async (tx) => {
      const now = new Date();
      if (!failure) {
        await tx.notification.update({
          where: { id },
          data: {
            status: 'SENT',
            sentAt: now,
            sendingSince: null,
            provider: provider.name,
            providerMessageId,
            lastError: null,
          },
        });
        await this.log(tx, row, 'SENT', provider.name, providerMessageId, null);
        await this.finished(tx, row);
        return 'sent' as const;
      }
      const error = `${failure.code ? `[${failure.code}] ` : ''}${failure.message}`.slice(0, 500);
      await this.log(tx, row, 'FAILED', provider.name, null, error);
      if (failure.retryable && row.attempts < MAX_SEND_ATTEMPTS) {
        await tx.notification.update({
          where: { id },
          data: {
            status: 'PENDING',
            sendingSince: null,
            sendAfter: new Date(now.getTime() + retryDelayMs(row.attempts)),
            provider: provider.name,
            lastError: error,
          },
        });
        return 'retry' as const;
      }
      await tx.notification.update({
        where: { id },
        data: {
          status: 'FAILED',
          sendingSince: null,
          failedAt: now,
          provider: provider.name,
          lastError: error,
        },
      });
      await this.failingNotice(tx, tenantId, now);
      await this.finished(tx, row);
      return 'failed' as const;
    });

    if (outcome === 'retry') {
      await this.queue.add(
        SEND_JOB,
        { tenantId, notificationId: id },
        { jobId: `send:${id}:${row.attempts}`, delayMs: retryDelayMs(row.attempts) },
      );
      this.logger.warn(`Message ${id} not sent (attempt ${row.attempts}), will retry`);
    }
    return outcome;
  }

  /** Re-queues messages whose job was lost, and settles those stuck mid-send. */
  async recover(): Promise<void> {
    const bucket = Math.floor(Date.now() / 600_000);
    for (const ref of await this.crossTenant.stalePending()) {
      await this.queue.add(
        SEND_JOB,
        { tenantId: ref.tenantId, notificationId: ref.id },
        { jobId: `send:${ref.id}:recover-${bucket}` },
      );
    }
    for (const ref of await this.crossTenant.staleSending()) {
      await this.prisma.withTenant(ref.tenantId, async (tx) => {
        const row = await tx.notification.findFirst({
          where: { tenantId: ref.tenantId, id: ref.id, status: 'SENDING' },
        });
        if (!row) return;
        const error =
          'Outcome unknown: the worker stopped while sending. Not resent automatically.';
        await tx.notification.update({
          where: { id: row.id },
          data: { status: 'FAILED', sendingSince: null, failedAt: new Date(), lastError: error },
        });
        await this.log(tx, row, 'FAILED', row.provider ?? 'unknown', null, error);
        await this.finished(tx, row);
      });
    }
  }

  // ---------------------------------------------------------------------------

  private async claim(
    tx: Tx,
    tenantId: string,
    id: string,
  ): Promise<SendOutcome | { row: Notification; provider: MessagingProvider }> {
    await tx.$queryRaw`SELECT id FROM notifications
      WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const row = await tx.notification.findFirst({ where: { tenantId, id } });
    if (!row || row.status !== 'PENDING') return 'noop';

    const unwanted = await this.unwanted(tx, row);
    if (unwanted === 'CANCELLED') {
      await tx.notification.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.finished(tx, row);
      return 'cancelled';
    }
    if (unwanted) return this.skip(tx, row, unwanted);

    const provider = row.channel ? this.providers.get(row.channel) : undefined;
    if (!provider) return this.skip(tx, row, 'CHANNEL_DISABLED');

    const profile = await this.customers.messagingProfile(tx, tenantId, row.customerId!);
    if (!profile || profile.deleted) return this.skip(tx, row, 'NO_CUSTOMER');
    const consent = row.purpose === 'MARKETING' ? profile.marketing : profile.reminders;
    if (!consent[consentField(row.channel!)]) return this.skip(tx, row, 'NO_CONSENT');

    const claimed = await tx.notification.update({
      where: { id },
      data: { status: 'SENDING', sendingSince: new Date(), attempts: { increment: 1 } },
    });
    return { row: claimed, provider };
  }

  /** Why a pending message should not go out any more (null: it should). */
  private async unwanted(tx: Tx, row: Notification): Promise<SkipReason | 'CANCELLED' | null> {
    if (row.campaignId) {
      const campaign = await tx.campaign.findFirst({
        where: { tenantId: row.tenantId, id: row.campaignId },
        select: { status: true },
      });
      return campaign?.status === 'SENDING' ? null : 'CANCELLED';
    }
    if (row.appointmentId && APPOINTMENT_EVENTS_NEEDING_BOOKING.includes(row.event)) {
      const appointment = await this.context.appointment(tx, row.tenantId, row.appointmentId);
      if (!appointment || !['BOOKED', 'CONFIRMED'].includes(appointment.status)) return 'CANCELLED';
      if (appointment.startsAt <= new Date()) return 'EXPIRED';
    }
    return null;
  }

  private async skip(tx: Tx, row: Notification, reason: SkipReason): Promise<SendOutcome> {
    await tx.notification.update({
      where: { id: row.id },
      data: { status: 'SKIPPED', skipReason: reason },
    });
    await this.finished(tx, row);
    return 'skipped';
  }

  private log(
    tx: Tx,
    row: Notification,
    status: NotificationStatus,
    provider: string,
    providerMessageId: string | null,
    error: string | null,
  ) {
    return tx.messageDelivery.create({
      data: {
        tenantId: row.tenantId,
        notificationId: row.id,
        kind: 'ATTEMPT',
        status,
        provider,
        providerMessageId,
        error,
      },
    });
  }

  private async finished(tx: Tx, row: Notification): Promise<void> {
    if (row.campaignId && this.campaignListener) {
      await this.campaignListener(tx, row.tenantId, row.campaignId);
    }
  }

  /** One notice a day for whoever manages messages, the first time one fails for good. */
  private async failingNotice(tx: Tx, tenantId: string, now: Date): Promise<void> {
    const business = await this.context.business(tx, tenantId);
    const today = localDate(now, business.timezone);
    await this.staff.post(tx, tenantId, {
      kind: 'MESSAGES_FAILING',
      permission: 'notifications.manage',
      title: 'Some client messages could not be sent',
      body: 'One or more messages failed after several attempts today. Open Messages to see why and resend them.',
      link: '/messages?status=FAILED',
      dedupeKey: `messages-failing:${today}`,
    });
  }
}

const CONSENT_FIELD: Record<MessageChannel, 'sms' | 'whatsapp' | 'email'> = {
  SMS: 'sms',
  WHATSAPP: 'whatsapp',
  EMAIL: 'email',
};
const consentField = (channel: MessageChannel) => CONSENT_FIELD[channel];

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Plain text → simple HTML (paragraphs, line breaks, links). */
export function textToHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) =>
      escapeHtml(p)
        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')
        .replace(/\n/g, '<br>'),
    )
    .map((p) => `<p>${p}</p>`)
    .join('\n');
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1f1a1c">\n${paragraphs}\n</body></html>`;
}

function toOutgoing(row: Notification): OutgoingMessage {
  const template = row.providerTemplate as {
    name: string;
    language: string;
    parameters: string[];
  } | null;
  return {
    id: row.id,
    channel: row.channel!,
    to: row.recipient!,
    subject: row.subject,
    body: row.body,
    ...(row.channel === 'EMAIL' ? { html: textToHtml(row.body) } : {}),
    locale: row.locale,
    ...(template ? { whatsappTemplate: template } : {}),
  };
}
