import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { addDays, localDate, type MessageEvent } from '@salon/shared';
import { dateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import { type OutboxDelivery, OutboxService } from '../jobs/outbox.service.js';
import {
  type AppointmentContext,
  formatDate,
  formatLocalDate,
  formatTime,
  MessageContextReader,
} from './message-context.js';
import { NotificationSettingsService } from './notification-settings.service.js';
import { NotificationsService, type PlannedMessage } from './notifications.service.js';
import { StaffNotificationsService } from './staff-notifications.service.js';

type Tx = Prisma.TransactionClient;

/** Messages about a booking that a later change withdraws if not sent yet. */
const BOOKING_MESSAGES = [
  'appointment.confirmation',
  'appointment.reminder',
  'appointment.rescheduled',
] as const;

const SUBSCRIBER = 'notifications';
/** Expiry notices go out this many days before the last day. */
export const EXPIRY_NOTICE_DAYS = 7;

/**
 * The automations (BR-N1): confirmations and change notices from appointment
 * events (outbox subscribers), reminders before appointments, expiry notices
 * for packages and memberships, and the low-stock alert in the staff inbox
 * (scheduled sweeps per business). Every message has a dedupe key, so an
 * event relayed twice or a sweep that runs twice changes nothing.
 */
@Injectable()
export class AutomationsService implements OnModuleInit {
  private readonly logger = new Logger('Automations');

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
    private readonly settings: NotificationSettingsService,
    private readonly context: MessageContextReader,
    private readonly staff: StaffNotificationsService,
  ) {}

  onModuleInit(): void {
    this.outbox.subscribe('appointment.booked', SUBSCRIBER, (e) => this.booked(e));
    this.outbox.subscribe('appointment.rescheduled', SUBSCRIBER, (e) => this.rescheduled(e));
    this.outbox.subscribe('appointment.cancelled', SUBSCRIBER, (e) => this.cancelled(e));
    this.jobs.registerSweep({
      name: 'appointment-reminders',
      everyMs: 5 * 60_000,
      run: (tenantId, now) => this.reminders(tenantId, now),
    });
    this.jobs.registerSweep({
      name: 'expiry-notices',
      everyMs: 6 * 3600_000,
      run: (tenantId, now) => this.expiryNotices(tenantId, now),
    });
    this.jobs.registerSweep({
      name: 'low-stock-alerts',
      everyMs: 6 * 3600_000,
      run: (tenantId, now) => this.lowStock(tenantId, now),
    });
  }

  // ---------------------------------------------------------------------------
  // Appointment events
  // ---------------------------------------------------------------------------

  async booked(event: OutboxDelivery): Promise<void> {
    if (event.payload.source === 'WALK_IN') return; // they are standing at the desk
    await this.planned(event.tenantId, async (tx) => {
      const settings = await this.settings.effective(tx, event.tenantId);
      if (!settings.confirmations) return [];
      const appointment = await this.upcoming(
        tx,
        event.tenantId,
        String(event.payload.appointmentId),
      );
      if (!appointment) return [];
      return [
        await this.planAppointment(tx, event.tenantId, appointment, 'appointment.confirmation', {
          dedupeKey: `appointment.confirmation:${appointment.id}`,
        }),
      ];
    });
  }

  async rescheduled(event: OutboxDelivery): Promise<void> {
    const appointmentId = String(event.payload.appointmentId);
    await this.planned(event.tenantId, async (tx) => {
      await this.notifications.cancelPendingForAppointment(
        tx,
        event.tenantId,
        appointmentId,
        BOOKING_MESSAGES,
      );
      const settings = await this.settings.effective(tx, event.tenantId);
      if (!settings.reschedules) return [];
      const appointment = await this.upcoming(tx, event.tenantId, appointmentId);
      if (!appointment) return [];
      return [
        await this.planAppointment(tx, event.tenantId, appointment, 'appointment.rescheduled', {
          dedupeKey: `appointment.rescheduled:${appointmentId}:${String(event.payload.startsAt)}`,
        }),
      ];
    });
  }

  async cancelled(event: OutboxDelivery): Promise<void> {
    const appointmentId = String(event.payload.appointmentId);
    await this.planned(event.tenantId, async (tx) => {
      await this.notifications.cancelPendingForAppointment(
        tx,
        event.tenantId,
        appointmentId,
        BOOKING_MESSAGES,
      );
      const settings = await this.settings.effective(tx, event.tenantId);
      if (!settings.cancellations) return [];
      const appointment = await this.context.appointment(tx, event.tenantId, appointmentId);
      // Only upcoming appointments: a late cancellation after the fact needs no notice.
      if (!appointment?.customerId || appointment.startsAt <= new Date()) return [];
      return [
        await this.planAppointment(tx, event.tenantId, appointment, 'appointment.cancelled', {
          dedupeKey: `appointment.cancelled:${appointmentId}`,
        }),
      ];
    });
  }

  // ---------------------------------------------------------------------------
  // Sweeps
  // ---------------------------------------------------------------------------

  /** Reminders for appointments starting within the business's reminder lead time. */
  async reminders(tenantId: string, now: Date): Promise<number> {
    let planned = 0;
    await this.planned(tenantId, async (tx) => {
      const settings = await this.settings.effective(tx, tenantId);
      if (!settings.reminders) return [];
      const hours = settings.reminderHoursBefore;
      const due = await this.context.remindable(
        tx,
        tenantId,
        now,
        new Date(now.getTime() + hours * 3600_000),
        hours,
      );
      const out: PlannedMessage[] = [];
      for (const { id, startsAt } of due) {
        const appointment = await this.context.appointment(tx, tenantId, id);
        if (!appointment) continue;
        const message = await this.planAppointment(
          tx,
          tenantId,
          appointment,
          'appointment.reminder',
          {
            dedupeKey: `appointment.reminder:${id}:${startsAt.toISOString()}`,
            respectQuietHours: true,
            // Quiet hours never push a reminder past half an hour before the start.
            latestSendAfter: new Date(startsAt.getTime() - 30 * 60_000),
          },
        );
        if (message.created) planned++;
        out.push(message);
      }
      return out;
    });
    return planned;
  }

  /** Notices a week before a package (with sessions left) or a membership ends. */
  async expiryNotices(tenantId: string, now: Date): Promise<number> {
    let planned = 0;
    await this.planned(tenantId, async (tx) => {
      const settings = await this.settings.effective(tx, tenantId);
      if (!settings.expiryNotices) return [];
      const business = await this.context.business(tx, tenantId);
      const target = addDays(localDate(now, business.timezone), EXPIRY_NOTICE_DAYS);
      const day = dateColumn(target);
      const out: PlannedMessage[] = [];
      for (const item of await this.context.expiringOn(tx, tenantId, day)) {
        const branch = await this.context.branch(tx, tenantId, item.branchId);
        const event: MessageEvent =
          item.kind === 'package' ? 'package.expiring' : 'membership.expiring';
        const message = await this.notifications.plan(tx, {
          tenantId,
          purpose: 'TRANSACTIONAL',
          event,
          customerId: item.customerId,
          branchId: item.branchId,
          dedupeKey: `${event}:${item.id}:${target}`,
          values: (locale) => ({
            itemName: item.name,
            date: formatLocalDate(day, locale),
            branchName: branch?.name ?? '',
            branchPhone: branch?.phone ?? '',
          }),
          respectQuietHours: true,
        });
        if (message.created) planned++;
        out.push(message);
      }
      return out;
    });
    return planned;
  }

  /** One staff notice per branch and day listing what is at or below its reorder level. */
  async lowStock(tenantId: string, now: Date): Promise<number> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const business = await this.context.business(tx, tenantId);
      const today = localDate(now, business.timezone);
      let posted = 0;
      for (const branch of await this.context.lowStock(tx, tenantId)) {
        const count = branch.products.length;
        const listed = branch.products
          .slice(0, 5)
          .map((p) => `${p.name} (${Number(p.quantity)} ${p.unit})`)
          .join(', ');
        const more = count > 5 ? ` and ${count - 5} more` : '';
        const created = await this.staff.post(tx, tenantId, {
          kind: 'LOW_STOCK',
          permission: 'inventory.view',
          branchId: branch.branchId,
          title: `${count} ${count === 1 ? 'product is' : 'products are'} low at ${branch.branchName}`,
          body: `${listed}${more}.`,
          link: '/inventory?low=1',
          dedupeKey: `low-stock:${branch.branchId}:${today}`,
        });
        if (created) posted++;
      }
      return posted;
    });
  }

  // ---------------------------------------------------------------------------

  /** Plans messages in one business transaction, then queues them once it commits. */
  private async planned(
    tenantId: string,
    work: (tx: Tx) => Promise<PlannedMessage[]>,
  ): Promise<void> {
    const messages = await this.prisma.withTenant(tenantId, work, { timeoutMs: 60_000 });
    await this.notifications.enqueue(tenantId, messages);
  }

  /** The appointment if it still stands, has a client and is in the future. */
  private async upcoming(
    tx: Tx,
    tenantId: string,
    appointmentId: string,
  ): Promise<AppointmentContext | null> {
    const appointment = await this.context.appointment(tx, tenantId, appointmentId);
    if (!appointment?.customerId) return null;
    if (!['BOOKED', 'CONFIRMED'].includes(appointment.status)) return null;
    return appointment.startsAt > new Date() ? appointment : null;
  }

  private async planAppointment(
    tx: Tx,
    tenantId: string,
    appointment: AppointmentContext,
    event: MessageEvent,
    options: { dedupeKey: string; respectQuietHours?: boolean; latestSendAfter?: Date },
  ): Promise<PlannedMessage> {
    const branch = await this.context.branch(tx, tenantId, appointment.branchId);
    const timeZone = branch?.timezone ?? (await this.context.business(tx, tenantId)).timezone;
    return this.notifications.plan(tx, {
      tenantId,
      purpose: 'TRANSACTIONAL',
      event,
      customerId: appointment.customerId,
      branchId: appointment.branchId,
      appointmentId: appointment.id,
      ...options,
      values: (locale) => ({
        date: formatDate(appointment.startsAt, locale, timeZone),
        time: formatTime(appointment.startsAt, locale, timeZone),
        services: appointment.services.join(', '),
        staff: appointment.staff.join(', '),
        branchName: branch?.name ?? '',
        branchPhone: branch?.phone ?? '',
      }),
    });
  }
}
