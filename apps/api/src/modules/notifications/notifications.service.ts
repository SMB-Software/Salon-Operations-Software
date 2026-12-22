import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  chooseChannel,
  type ChannelChoice,
  firstName,
  MESSAGE_EVENT_DEFINITIONS,
  type MessageChannel,
  type MessageEvent,
  type MessagePurpose,
  minutesUntilQuietEnds,
  type Notification as NotificationDto,
  OPT_OUT_FOOTER,
  renderTemplate,
  resolveLocale,
  type SkipReason,
  type SupportedLocale,
  type TemplateValues,
  toZonedParts,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { CursorPaginatedResult, TimeIdCursor } from '../../common/dto/cursor-pagination.dto.js';
import { conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Notification, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { JOB_QUEUE, type JobQueue } from '../jobs/job-queue.js';
import type { ListNotificationsQuery } from './dto/notifications.dto.js';
import { MessageContextReader } from './message-context.js';
import { NotificationSettingsService } from './notification-settings.service.js';
import { WHATSAPP_LANGUAGE } from './providers/messaging-provider.js';
import { TemplatesService } from './templates.service.js';
import { UnsubscribeLinks } from './unsubscribe-links.js';

type Tx = Prisma.TransactionClient;

/** The send job: one per message attempt. */
export const SEND_JOB = 'notification.send';

export interface PlanMessageInput {
  tenantId: string;
  purpose: MessagePurpose;
  /** Template event; campaigns pass their own content instead. */
  event: MessageEvent | 'campaign';
  customerId: string | null;
  branchId: string | null;
  appointmentId?: string | null;
  campaignId?: string | null;
  /** One message per key and business: planning the same key again returns the first. */
  dedupeKey: string;
  /**
   * Values for the template, besides the client's and the business's names;
   * a function when they depend on the client's language (dates, times).
   */
  values: TemplateValues | ((locale: SupportedLocale) => TemplateValues);
  /** Campaigns: the channel and the words are fixed. */
  campaign?: { channel: MessageChannel; subject: string | null; body: string };
  /** Earliest send time (default now); quiet hours may push it later. */
  sendAfter?: Date;
  /** Wait for the end of quiet hours (reminders, campaigns)... */
  respectQuietHours?: boolean;
  /** ...but never past this (a reminder must arrive before the appointment). */
  latestSendAfter?: Date;
}

export interface PlannedMessage {
  id: string;
  status: Notification['status'];
  /** False when the key had been planned before (nothing new happened). */
  created: boolean;
  sendAfter: Date;
}

/** Ids planned in a transaction, to enqueue once it commits. */
export type PlannedBatch = PlannedMessage[];

/**
 * Client messages (BR-N1, BR-N2): planning them (consent, channel, language,
 * template), queuing them, and the message log. Sending is
 * NotificationSender's job.
 *
 * "No message is sent without consent": a message is planned on a channel
 * only if the client agreed to its purpose there (else it is recorded as
 * SKIPPED with the reason), consent is checked again just before sending,
 * and the database refuses to mark a message SENDING without it (trigger).
 */
@Injectable()
export class NotificationsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
    private readonly settings: NotificationSettingsService,
    private readonly templates: TemplatesService,
    private readonly context: MessageContextReader,
    private readonly unsubscribe: UnsubscribeLinks,
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
  ) {}

  onModuleInit(): void {
    this.customers.registerMergeParticipant('notifications', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) =>
        (
          await tx.notification.updateMany({
            where: { tenantId, customerId: sourceId },
            data: { customerId: targetId },
          })
        ).count,
    });
  }

  // ---------------------------------------------------------------------------
  // Planning and queuing
  // ---------------------------------------------------------------------------

  /**
   * Plans one message in the caller's transaction: creates the notification
   * (PENDING, or SKIPPED with the reason) unless its dedupe key exists.
   * Call `enqueue()` with the result after the transaction commits.
   */
  async plan(tx: Tx, input: PlanMessageInput): Promise<PlannedMessage> {
    const existing = await tx.notification.findUnique({
      where: { tenantId_dedupeKey: { tenantId: input.tenantId, dedupeKey: input.dedupeKey } },
      select: { id: true, status: true, sendAfter: true },
    });
    if (existing) return { ...existing, created: false };

    const settings = await this.settings.effective(tx, input.tenantId);
    const business = await this.context.business(tx, input.tenantId);
    const profile = input.customerId
      ? await this.customers.messagingProfile(tx, input.tenantId, input.customerId)
      : null;
    const locale = resolveLocale(profile?.preferredLocale ?? business.defaultLocale);
    const base = {
      tenantId: input.tenantId,
      customerId: profile?.id ?? null,
      branchId: input.branchId,
      appointmentId: input.appointmentId ?? null,
      campaignId: input.campaignId ?? null,
      purpose: input.purpose,
      event: input.event,
      locale,
      dedupeKey: input.dedupeKey,
    };

    // Who, on which channel.
    let choice: ChannelChoice;
    if (!profile || profile.deleted) {
      choice = { channel: null, reason: 'NO_CUSTOMER' };
    } else {
      const consent = input.purpose === 'MARKETING' ? profile.marketing : profile.reminders;
      const order = input.campaign ? [input.campaign.channel] : settings.channelOrder;
      choice = chooseChannel(order, settings.usable, {
        phone: profile.phone,
        email: profile.email,
        consent,
      });
    }

    const values: TemplateValues = {
      businessName: business.name,
      ...(profile
        ? { customerName: profile.fullName, firstName: firstName(profile.fullName) }
        : {}),
      ...(typeof input.values === 'function' ? input.values(locale) : input.values),
    };

    if (choice.channel === null) {
      const row = await this.create(tx, {
        ...base,
        channel: null,
        recipient: null,
        subject: null,
        body: await this.preview(tx, input, locale, values),
        status: 'SKIPPED',
        skipReason: choice.reason,
      });
      return { id: row.id, status: row.status, created: true, sendAfter: row.sendAfter };
    }

    const content = await this.compose(tx, input, choice.channel, locale, values, profile!.id);
    const sendAfter = await this.sendTime(tx, input, settings);
    const row = await this.create(tx, {
      ...base,
      channel: choice.channel,
      recipient: choice.address,
      subject: content.subject,
      body: content.body,
      providerTemplate: content.providerTemplate,
      status: 'PENDING',
      sendAfter,
    });
    return { id: row.id, status: row.status, created: true, sendAfter: row.sendAfter };
  }

  /** Queues the send of new PENDING messages (after the planning transaction committed). */
  async enqueue(tenantId: string, planned: readonly PlannedMessage[]): Promise<void> {
    const now = Date.now();
    for (const message of planned) {
      if (!message.created || message.status !== 'PENDING') continue;
      await this.queue.add(
        SEND_JOB,
        { tenantId, notificationId: message.id },
        {
          jobId: `send:${message.id}:0`,
          delayMs: Math.max(message.sendAfter.getTime() - now, 0),
        },
      );
    }
  }

  /**
   * Withdraws messages not yet sent about an appointment (it moved or was
   * cancelled): its confirmation and reminder, never what is being sent now.
   */
  async cancelPendingForAppointment(
    tx: Tx,
    tenantId: string,
    appointmentId: string,
    events: readonly string[],
  ): Promise<number> {
    const result = await tx.notification.updateMany({
      where: { tenantId, appointmentId, status: 'PENDING', event: { in: [...events] } },
      data: { status: 'CANCELLED' },
    });
    return result.count;
  }

  // ---------------------------------------------------------------------------
  // The message log (API)
  // ---------------------------------------------------------------------------

  list(query: ListNotificationsQuery): Promise<CursorPaginatedResult<NotificationDto>> {
    const cursor = query.cursor ? TimeIdCursor.decode(query.cursor) : undefined;
    if (cursor === null) throw new BadRequestException('Invalid cursor');
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      const where: Prisma.NotificationWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        // Branch-scoped staff see messages of their branches, and campaigns (no branch).
        ...(allowed ? { OR: [{ branchId: null }, { branchId: { in: [...allowed] } }] } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.channel ? { channel: query.channel } : {}),
        ...(query.purpose ? { purpose: query.purpose } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.appointmentId ? { appointmentId: query.appointmentId } : {}),
        ...(query.campaignId ? { campaignId: query.campaignId } : {}),
        ...(cursor
          ? {
              AND: [
                {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                },
              ],
            }
          : {}),
      };
      const rows = await tx.notification.findMany({
        where,
        include: { customer: { select: { id: true, fullName: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return new CursorPaginatedResult(page.map(toNotificationDto), {
        limit: query.limit,
        nextCursor:
          rows.length > query.limit && last ? TimeIdCursor.encode(last.createdAt, last.id) : null,
      });
    });
  }

  get(id: string): Promise<NotificationDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.find(tx, id, true);
      return toNotificationDto(row);
    });
  }

  /**
   * Sends a FAILED message again (a new attempt of the same message, never a
   * second message). Consent is checked again when it is sent.
   */
  async retry(id: string): Promise<NotificationDto> {
    const tenantId = RequestContext.requireTenantId();
    const result = await this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.find(tx, id);
      if (row.status !== 'FAILED') {
        throw conflict('NOT_FAILED', 'Only a message that failed can be sent again');
      }
      const updated = await tx.notification.update({
        where: { id },
        data: { status: 'PENDING', sendAfter: new Date(), failedAt: null },
        include: { customer: { select: { id: true, fullName: true } } },
      });
      await this.audit.record(tx, {
        action: 'notification.resent',
        entityType: 'notification',
        entityId: id,
        metadata: { channel: row.channel, attempts: row.attempts },
      });
      return updated;
    });
    await this.queue.add(
      SEND_JOB,
      { tenantId, notificationId: id },
      { jobId: `send:${id}:${result.attempts}:retry` },
    );
    return toNotificationDto(result);
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private async find(tx: Tx, id: string, withDeliveries = false) {
    const allowed = RequestContext.branchFilter();
    const row = await tx.notification.findFirst({
      where: {
        tenantId: RequestContext.requireTenantId(),
        id,
        ...(allowed ? { OR: [{ branchId: null }, { branchId: { in: [...allowed] } }] } : {}),
      },
      include: {
        customer: { select: { id: true, fullName: true } },
        ...(withDeliveries ? { deliveries: { orderBy: { occurredAt: 'asc' as const } } } : {}),
      },
    });
    if (!row) throw new NotFoundException('Message not found');
    return row;
  }

  private create(tx: Tx, data: Prisma.NotificationUncheckedCreateInput) {
    return tx.notification.create({ data });
  }

  /** The words for a skipped message (SMS text in the client's language), for the log. */
  private async preview(
    tx: Tx,
    input: PlanMessageInput,
    locale: string,
    values: TemplateValues,
  ): Promise<string> {
    if (input.campaign) return renderTemplate(input.campaign.body, values);
    const t = await this.templates.resolve(
      tx,
      input.tenantId,
      input.event as MessageEvent,
      'SMS',
      locale,
    );
    return renderTemplate(t.body, values);
  }

  private async compose(
    tx: Tx,
    input: PlanMessageInput,
    channel: MessageChannel,
    locale: string,
    values: TemplateValues,
    customerId: string,
  ): Promise<{ subject: string | null; body: string; providerTemplate?: Prisma.InputJsonValue }> {
    const language = WHATSAPP_LANGUAGE[locale] ?? 'en';
    if (input.campaign) {
      let body = renderTemplate(input.campaign.body, values);
      if (channel === 'EMAIL') {
        const link = this.unsubscribe.url({ tenantId: input.tenantId, customerId, channel });
        body = `${body}\n\n—\nTo stop these emails: ${link}`;
      } else {
        body = `${body}\n${OPT_OUT_FOOTER[resolveLocale(locale)]}`;
      }
      return {
        subject: input.campaign.subject ? renderTemplate(input.campaign.subject, values) : null,
        body,
        ...(channel === 'WHATSAPP'
          ? {
              providerTemplate: {
                name: 'salon_marketing_message',
                language,
                parameters: [values.businessName ?? '', body],
              },
            }
          : {}),
      };
    }
    const event = input.event as MessageEvent;
    const t = await this.templates.resolve(tx, input.tenantId, event, channel, locale);
    return {
      subject: t.subject ? renderTemplate(t.subject, values) : null,
      body: renderTemplate(t.body, values),
      ...(channel === 'WHATSAPP'
        ? {
            providerTemplate: {
              name: t.whatsappTemplateName ?? `salon_${event.replace(/[.-]/g, '_')}`,
              language,
              parameters: MESSAGE_EVENT_DEFINITIONS[event].variables.map((v) => values[v] ?? ''),
            },
          }
        : {}),
    };
  }

  /** `sendAfter`, moved past the business's quiet hours when asked to. */
  private async sendTime(
    tx: Tx,
    input: PlanMessageInput,
    settings: { quietHoursStart: number | null; quietHoursEnd: number | null },
  ): Promise<Date> {
    const at = input.sendAfter ?? new Date();
    if (!input.respectQuietHours || settings.quietHoursStart === null) return at;
    const deferred = await this.afterQuietHours(tx, input, settings, at);
    return input.latestSendAfter && deferred > input.latestSendAfter ? at : deferred;
  }

  private async afterQuietHours(
    tx: Tx,
    input: PlanMessageInput,
    settings: { quietHoursStart: number | null; quietHoursEnd: number | null },
    at: Date,
  ): Promise<Date> {
    const timeZone = input.branchId
      ? ((await this.context.branch(tx, input.tenantId, input.branchId))?.timezone ?? null)
      : null;
    const zone = timeZone ?? (await this.context.business(tx, input.tenantId)).timezone;
    const parts = toZonedParts(at, zone);
    const wait = minutesUntilQuietEnds(
      parts.minute,
      settings.quietHoursStart,
      settings.quietHoursEnd,
    );
    return wait ? new Date(at.getTime() + wait * 60_000) : at;
  }
}

type NotificationRow = Notification & {
  customer: { id: string; fullName: string } | null;
  deliveries?: {
    id: string;
    kind: 'ATTEMPT' | 'RECEIPT';
    status: Notification['status'];
    provider: string;
    providerMessageId: string | null;
    error: string | null;
    occurredAt: Date;
  }[];
};

export function toNotificationDto(row: NotificationRow): NotificationDto {
  return {
    id: row.id,
    channel: row.channel,
    purpose: row.purpose,
    event: row.event,
    locale: row.locale,
    recipient: row.recipient,
    customer: row.customer,
    appointmentId: row.appointmentId,
    campaignId: row.campaignId,
    subject: row.subject,
    body: row.body,
    status: row.status,
    skipReason: (row.skipReason as SkipReason | null) ?? null,
    attempts: row.attempts,
    lastError: row.lastError,
    sendAfter: row.sendAfter.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    ...(row.deliveries
      ? {
          deliveries: row.deliveries.map((d) => ({
            id: d.id,
            kind: d.kind,
            status: d.status,
            provider: d.provider,
            providerMessageId: d.providerMessageId,
            error: d.error,
            occurredAt: d.occurredAt.toISOString(),
          })),
        }
      : {}),
  };
}
