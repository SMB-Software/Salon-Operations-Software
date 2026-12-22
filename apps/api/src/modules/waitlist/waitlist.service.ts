import { Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import {
  bookingWindow,
  localDate,
  OPEN_WAITLIST_STATUSES,
  suitsWaitlistWindow,
  toZonedParts,
  type WaitlistEntry,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AvailabilityService } from '../appointments/availability.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { type OutboxDelivery, OutboxService } from '../jobs/outbox.service.js';
import { formatLocalDate } from '../notifications/message-context.js';
import {
  NotificationsService,
  type PlannedMessage,
} from '../notifications/notifications.service.js';
import { StaffNotificationsService } from '../notifications/staff-notifications.service.js';
import { ONLINE_BOOKING_EXPIRED } from '../online-booking/booking-payments.service.js';
import type { PublicWaitlistDto } from '../online-booking/dto/online-booking.dto.js';
import { OnlineBookingSettingsService } from '../online-booking/online-booking-settings.service.js';
import { notBookable, PublicBookingScope } from '../online-booking/public-booking-scope.js';
import type { CreateWaitlistEntryDto, ListWaitlistQuery } from './dto/waitlist.dto.js';

type Tx = Prisma.TransactionClient;

const ENTRY_INCLUDE = {
  customer: { select: { id: true, fullName: true, phone: true } },
  service: { select: { id: true, name: true } },
  employee: { select: { id: true, fullName: true } },
} satisfies Prisma.WaitlistEntryInclude;

type EntryRow = Prisma.WaitlistEntryGetPayload<{ include: typeof ENTRY_INCLUDE }>;

const SUBSCRIBER = 'waitlist';
/** A freed time is offered to at most this many waiting clients (first come, first told). */
export const OFFERS_PER_OPENING = 3;

/** What the public page shows after joining. */
export interface WaitlistJoined {
  date: string;
  serviceName: string;
}

/**
 * The waitlist (G-15): clients who want a time on a day that is full. When a
 * time opens (a cancellation, a hold released unpaid) the first waiting
 * clients whose service, staff member and time window fit are told by
 * message and the desk sees it in the staff inbox; booking them is a normal
 * booking, which closes their entry. Entries lapse once their date passes.
 */
@Injectable()
export class WaitlistService implements OnModuleInit {
  private readonly logger = new Logger('Waitlist');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly jobs: JobsService,
    private readonly availability: AvailabilityService,
    private readonly customers: CustomersService,
    private readonly notifications: NotificationsService,
    private readonly staff: StaffNotificationsService,
    private readonly scope: PublicBookingScope,
    private readonly onlineBooking: OnlineBookingSettingsService,
  ) {}

  onModuleInit(): void {
    this.outbox.subscribe('appointment.cancelled', SUBSCRIBER, async (e) => {
      await this.opened(e);
    });
    this.outbox.subscribe(ONLINE_BOOKING_EXPIRED, SUBSCRIBER, async (e) => {
      await this.opened(e);
    });
    this.outbox.subscribe('appointment.booked', SUBSCRIBER, (e) => this.booked(e));
    this.jobs.registerSweep({
      name: 'waitlist-expiry',
      everyMs: 6 * 3600_000,
      run: (tenantId, now) => this.expire(tenantId, now),
    });
    this.customers.registerMergeParticipant('waitlist', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) => {
        // One open entry per client, service and day: the duplicate's go.
        const targetOpen = await tx.waitlistEntry.findMany({
          where: { tenantId, customerId: targetId, status: { in: [...OPEN_WAITLIST_STATUSES] } },
          select: { serviceId: true, date: true },
        });
        for (const open of targetOpen) {
          await tx.waitlistEntry.updateMany({
            where: {
              tenantId,
              customerId: sourceId,
              serviceId: open.serviceId,
              date: open.date,
              status: { in: [...OPEN_WAITLIST_STATUSES] },
            },
            data: { status: 'CANCELLED' },
          });
        }
        return (
          await tx.waitlistEntry.updateMany({
            where: { tenantId, customerId: sourceId },
            data: { customerId: targetId },
          })
        ).count;
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Staff
  // ---------------------------------------------------------------------------

  list(query: ListWaitlistQuery): Promise<PaginatedResult<WaitlistEntry>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
      const where: Prisma.WaitlistEntryWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.branchId
          ? { branchId: query.branchId }
          : allowed
            ? { branchId: { in: [...allowed] } }
            : {}),
        ...(query.date ? { date: dateColumn(query.date) } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        status: { in: query.status?.length ? query.status : [...OPEN_WAITLIST_STATUSES] },
        ...(query.search?.trim()
          ? { customer: { fullName: { contains: query.search.trim(), mode: 'insensitive' } } }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.waitlistEntry.findMany({
          where,
          include: ENTRY_INCLUDE,
          orderBy: [{ date: 'asc' }, { createdAt: query.order === 'desc' ? 'desc' : 'asc' }],
          skip: query.skip,
          take: query.pageSize,
        }),
        tx.waitlistEntry.count({ where }),
      ]);
      return PaginatedResult.of(rows.map(toEntry), total, query);
    });
  }

  create(dto: CreateWaitlistEntryDto): Promise<WaitlistEntry> {
    return this.prisma.withCurrentTenant(async (tx) => {
      RequestContext.assertBranchAccess(dto.branchId);
      const tenantId = RequestContext.requireTenantId();
      const customer = await tx.customer.findFirst({
        where: { tenantId, id: dto.customerId, deletedAt: null },
        select: { id: true },
      });
      if (!customer) throw businessRule('UNKNOWN_CUSTOMER', 'Client not found');
      const row = await this.add(tx, {
        ...dto,
        source: 'FRONT_DESK',
        createdById: RequestContext.actor().userId,
      });
      return toEntry(row);
    });
  }

  cancel(id: string): Promise<WaitlistEntry> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const row = await tx.waitlistEntry.findFirst({ where: { tenantId, id } });
      if (!row) throw new NotFoundException('Waitlist entry not found');
      RequestContext.assertBranchAccess(row.branchId);
      if (!OPEN_WAITLIST_STATUSES.includes(row.status)) {
        throw conflict('WAITLIST_CLOSED', 'This entry is no longer on the waitlist');
      }
      const updated = await tx.waitlistEntry.update({
        where: { id },
        data: { status: 'CANCELLED' },
        include: ENTRY_INCLUDE,
      });
      await this.audit.record(tx, {
        action: 'waitlist.removed',
        entityType: 'waitlist_entry',
        entityId: id,
        before: { status: row.status },
        after: { status: 'CANCELLED' },
      });
      return toEntry(updated);
    });
  }

  // ---------------------------------------------------------------------------
  // Public page
  // ---------------------------------------------------------------------------

  joinOnline(slug: string, dto: PublicWaitlistDto): Promise<WaitlistJoined> {
    if (dto.website) throw businessRule('REJECTED', 'This request could not be accepted');
    return this.scope.bySlug(slug, (business) =>
      this.prisma.withCurrentTenant(async (tx) => {
        const settings = await this.onlineBooking.effective(tx, business.id);
        if (!settings.enabled) throw notBookable();
        const offered = await this.onlineBooking.serviceIds(tx, business.id);
        if (!offered.includes(dto.serviceId)) {
          throw businessRule('NOT_OFFERED_ONLINE', 'This service cannot be booked online');
        }
        if (dto.employeeId && !settings.allowStaffChoice) {
          throw businessRule('STAFF_CHOICE_OFF', 'This business assigns the staff member itself');
        }
        const branch = await tx.branch.findFirst({
          where: { tenantId: business.id, id: dto.branchId, status: 'ACTIVE', deletedAt: null },
        });
        if (!branch) throw new NotFoundException('Branch not found');
        const window = bookingWindow(new Date(), settings, branch.timezone ?? business.timezone);
        if (dto.date > window.lastDate) {
          throw businessRule('OUTSIDE_BOOKING_WINDOW', 'This date can not be booked online yet');
        }
        const { customer } = await this.customers.identifyOnlineClient(tx, {
          fullName: dto.client.fullName,
          phone: dto.client.phone,
          email: dto.client.email ?? null,
          reminders: dto.consent.reminders,
          marketing: dto.consent.marketing,
          preferredLocale: dto.locale ?? null,
        });
        const row = await this.add(tx, {
          branchId: branch.id,
          customerId: customer.id,
          serviceId: dto.serviceId,
          employeeId: dto.employeeId ?? null,
          date: dto.date,
          fromMinute: dto.fromMinute ?? null,
          toMinute: dto.toMinute ?? null,
          notes: null,
          source: 'ONLINE',
          createdById: null,
        });
        return { date: dto.date, serviceName: row.service.name };
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // Reactions
  // ---------------------------------------------------------------------------

  /** A time opened up (cancellation or released hold): tell the first clients it suits. */
  async opened(event: OutboxDelivery): Promise<number> {
    const appointmentId = String(event.payload.appointmentId);
    const tenantId = event.tenantId;
    const planned = await this.scope.byId(tenantId, (business) =>
      this.prisma.withTenant(
        tenantId,
        async (tx) => {
          const appointment = await tx.appointment.findFirst({
            where: { tenantId, id: appointmentId },
            select: { branchId: true, startsAt: true, branch: { select: { timezone: true } } },
          });
          if (!appointment) return [];
          const now = new Date();
          if (appointment.startsAt <= now) return [];
          const timeZone = appointment.branch.timezone ?? business.timezone;
          const date = localDate(appointment.startsAt, timeZone);
          const waiting = await tx.waitlistEntry.findMany({
            where: {
              tenantId,
              branchId: appointment.branchId,
              date: dateColumn(date),
              status: 'WAITING',
            },
            include: ENTRY_INCLUDE,
            orderBy: { createdAt: 'asc' },
          });
          if (!waiting.length) return [];
          const settings = await this.onlineBooking.effective(tx, tenantId);
          const tenant = await tx.tenant.findUniqueOrThrow({
            where: { id: tenantId },
            select: { slug: true },
          });
          const branch = await tx.branch.findUniqueOrThrow({
            where: { id: appointment.branchId },
            select: { name: true, phone: true },
          });
          const link = settings.enabled ? this.onlineBooking.bookingUrl(tenant.slug) : '';

          const messages: PlannedMessage[] = [];
          let offers = 0;
          for (const entry of waiting) {
            if (offers >= OFFERS_PER_OPENING) break;
            const slots = await this.availability
              .slots(
                tx,
                {
                  branchId: appointment.branchId,
                  date,
                  items: [{ serviceId: entry.serviceId, employeeId: entry.employeeId }],
                },
                { notBefore: now },
              )
              // A service withdrawn since they joined: nothing to offer them.
              .catch(() => []);
            const fits = slots.some((slot) =>
              suitsWaitlistWindow(entry, toZonedParts(new Date(slot.startsAt), timeZone).minute),
            );
            if (!fits) continue;
            offers++;
            await tx.waitlistEntry.update({
              where: { id: entry.id },
              data: { status: 'OFFERED', offeredAt: now },
            });
            messages.push(
              await this.notifications.plan(tx, {
                tenantId,
                purpose: 'TRANSACTIONAL',
                event: 'waitlist.slot-available',
                customerId: entry.customerId,
                branchId: entry.branchId,
                dedupeKey: `waitlist.slot-available:${entry.id}`,
                values: (locale) => ({
                  services: entry.service.name,
                  date: formatLocalDate(entry.date, locale),
                  branchName: branch.name,
                  branchPhone: branch.phone ?? '',
                  link,
                }),
              }),
            );
            await this.staff.post(tx, tenantId, {
              kind: 'WAITLIST',
              permission: 'appointments.view',
              branchId: entry.branchId,
              title: `A time opened for ${entry.customer.fullName}`,
              body: `${entry.service.name} on ${date}: they were on the waitlist and have been told.${
                entry.customer.phone ? ` Phone: ${entry.customer.phone}.` : ''
              }`,
              link: '/appointments/waitlist',
              dedupeKey: `waitlist.offered:${entry.id}`,
            });
          }
          return messages;
        },
        { timeoutMs: 60_000 },
      ),
    );
    if (planned?.length) await this.notifications.enqueue(tenantId, planned);
    return planned?.length ?? 0;
  }

  /** A booking for a waiting client on their date closes their entry for that service. */
  async booked(event: OutboxDelivery): Promise<void> {
    const customerId = event.payload.customerId;
    if (typeof customerId !== 'string') return;
    const tenantId = event.tenantId;
    const appointmentId = String(event.payload.appointmentId);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const appointment = await tx.appointment.findFirst({
        where: {
          tenantId,
          id: appointmentId,
          status: { in: ['BOOKED', 'CONFIRMED', 'CHECKED_IN'] },
        },
        select: {
          branchId: true,
          startsAt: true,
          branch: { select: { timezone: true, tenant: { select: { timezone: true } } } },
          lines: { select: { serviceId: true } },
        },
      });
      if (!appointment) return;
      const timeZone = appointment.branch.timezone ?? appointment.branch.tenant.timezone;
      await tx.waitlistEntry.updateMany({
        where: {
          tenantId,
          customerId,
          branchId: appointment.branchId,
          date: dateColumn(localDate(appointment.startsAt, timeZone)),
          serviceId: { in: appointment.lines.map((l) => l.serviceId) },
          status: { in: [...OPEN_WAITLIST_STATUSES] },
        },
        data: { status: 'BOOKED', appointmentId },
      });
    });
  }

  /** Entries whose date has passed lapse. */
  async expire(tenantId: string, now: Date): Promise<number> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { timezone: true },
      });
      // A day's grace for branches west of the business's timezone.
      const cutoff = localDate(new Date(now.getTime() - 24 * 3600_000), tenant.timezone);
      const result = await tx.waitlistEntry.updateMany({
        where: {
          tenantId,
          date: { lt: dateColumn(cutoff) },
          status: { in: [...OPEN_WAITLIST_STATUSES] },
        },
        data: { status: 'EXPIRED' },
      });
      if (result.count) this.logger.debug(`${result.count} waitlist entries lapsed`);
      return result.count;
    });
  }

  // ---------------------------------------------------------------------------

  private async add(
    tx: Tx,
    input: {
      branchId: string;
      customerId: string;
      serviceId: string;
      employeeId?: string | null;
      date: string;
      fromMinute?: number | null;
      toMinute?: number | null;
      notes?: string | null;
      source: 'FRONT_DESK' | 'ONLINE';
      createdById: string | null;
    },
  ): Promise<EntryRow> {
    const tenantId = RequestContext.requireTenantId();
    const branch = await tx.branch.findFirst({
      where: { tenantId, id: input.branchId, deletedAt: null },
      select: { id: true, status: true, timezone: true },
    });
    if (!branch || branch.status !== 'ACTIVE') {
      throw businessRule('BRANCH_INACTIVE', 'This branch is closed for bookings');
    }
    const today = localDate(
      new Date(),
      branch.timezone ?? RequestContext.requireTenantRegion().timezone,
    );
    if (input.date < today) throw businessRule('DATE_PASSED', 'This date has passed');
    if (input.fromMinute != null && input.toMinute != null && input.fromMinute > input.toMinute) {
      throw businessRule('INVALID_WINDOW', 'The earliest time must be before the latest');
    }
    const service = await tx.service.findFirst({
      where: { tenantId, id: input.serviceId, deletedAt: null, isActive: true },
      select: { id: true },
    });
    if (!service) throw businessRule('UNKNOWN_SERVICE', 'This service is not available');
    if (input.employeeId) {
      const performs = await tx.employeeService.count({
        where: {
          tenantId,
          serviceId: input.serviceId,
          employee: {
            id: input.employeeId,
            branchId: branch.id,
            status: 'ACTIVE',
            deletedAt: null,
          },
        },
      });
      if (!performs) {
        throw businessRule(
          'UNKNOWN_EMPLOYEE',
          'This staff member does not perform the service here',
        );
      }
    }
    const open = await tx.waitlistEntry.count({
      where: {
        tenantId,
        customerId: input.customerId,
        serviceId: input.serviceId,
        date: dateColumn(input.date),
        status: { in: [...OPEN_WAITLIST_STATUSES] },
      },
    });
    if (open) {
      throw conflict('ALREADY_WAITLISTED', 'This client is already on the waitlist for that day');
    }
    const row = await tx.waitlistEntry.create({
      data: {
        tenantId,
        branchId: branch.id,
        customerId: input.customerId,
        serviceId: input.serviceId,
        employeeId: input.employeeId ?? null,
        date: dateColumn(input.date),
        fromMinute: input.fromMinute ?? null,
        toMinute: input.toMinute ?? null,
        notes: input.notes ?? null,
        source: input.source,
        createdById: input.createdById,
      },
      include: ENTRY_INCLUDE,
    });
    await this.audit.record(tx, {
      action: 'waitlist.added',
      entityType: 'waitlist_entry',
      entityId: row.id,
      after: {
        branchId: row.branchId,
        customerId: row.customerId,
        serviceId: row.serviceId,
        date: input.date,
        source: input.source,
      },
    });
    return row;
  }
}

export function toEntry(row: EntryRow): WaitlistEntry {
  return {
    id: row.id,
    branchId: row.branchId,
    customer: { id: row.customer.id, fullName: row.customer.fullName, phone: row.customer.phone },
    service: { id: row.service.id, name: row.service.name },
    employee: row.employee ? { id: row.employee.id, fullName: row.employee.fullName } : null,
    date: fromDateColumn(row.date),
    fromMinute: row.fromMinute,
    toMinute: row.toMinute,
    notes: row.notes,
    status: row.status,
    source: row.source,
    offeredAt: row.offeredAt?.toISOString() ?? null,
    appointmentId: row.appointmentId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
