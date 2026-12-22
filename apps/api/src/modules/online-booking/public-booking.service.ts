import { randomInt } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  API_DEFAULT_VERSION,
  API_PREFIX,
  BOOKING_REFERENCE_ALPHABET,
  bookingWindow,
  canCancelOnline,
  compareMoney,
  depositAmount,
  formatBookingReference,
  type HostedCheckout,
  isSupportedLocale,
  isWithinBookingWindow,
  ONLINE_BOOKING_LIMITS,
  type OnlineBookingCreated,
  type OnlineBookingView,
  type PublicBranch,
  type PublicBusiness,
  type PublicCatalogue,
  type PublicService,
  type PublicSlot,
  sumMoney,
} from '@salon/shared';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Branch, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { AvailabilityService } from '../appointments/availability.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { ServicesService } from '../services/services.service.js';
import { StaffNotificationsService } from '../notifications/staff-notifications.service.js';
import { BookingLinks } from './booking-links.js';
import type {
  PublicAvailabilityQuery,
  PublicBookingDto,
  PublicClientDto,
  PublicConsentDto,
} from './dto/online-booking.dto.js';
import type { BookableBusiness } from './online-booking.cross-tenant.js';
import {
  depositValueString,
  type EffectiveSettings,
  OnlineBookingSettingsService,
} from './online-booking-settings.service.js';
import { PAYMENT_GATEWAY, type PaymentGateway } from './payments/payment-gateway.js';
import { notBookable, PublicBookingScope } from './public-booking-scope.js';

type Tx = Prisma.TransactionClient;

const BOOKING_INCLUDE = {
  branch: true,
  customer: { select: { fullName: true, phone: true, email: true } },
  deposit: true,
  appointment: {
    include: {
      lines: {
        orderBy: [{ startsAt: 'asc' }, { sortOrder: 'asc' }],
        include: {
          service: { select: { name: true } },
          employee: { select: { fullName: true } },
        },
      },
    },
  },
} satisfies Prisma.OnlineBookingInclude;

type BookingRow = Prisma.OnlineBookingGetPayload<{ include: typeof BOOKING_INCLUDE }>;

/** Bookings that still hold a time: they count towards the per-phone limit. */
const ACTIVE_BOOKING = ['PENDING_PAYMENT', 'CONFIRMED'] as const;

/** The context every public request resolves first. */
interface Bookable {
  business: BookableBusiness;
  tenant: { name: string; currencyCode: string; defaultLocale: string };
  settings: EffectiveSettings;
}

/**
 * The public booking page (BR-OB1, BR-OB2): a business's profile, its
 * services offered online, free start times, the booking itself, and the
 * client's private link to view or cancel it. Runs as the online booking
 * service principal of the business (PublicBookingScope): every read and
 * write is inside that business, under row-level security.
 */
@Injectable()
export class PublicBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: PublicBookingScope,
    private readonly settings: OnlineBookingSettingsService,
    private readonly appointments: AppointmentsService,
    private readonly slotSearch: AvailabilityService,
    private readonly services: ServicesService,
    private readonly customers: CustomersService,
    private readonly staff: StaffNotificationsService,
    private readonly audit: AuditService,
    private readonly links: BookingLinks,
    private readonly config: AppConfigService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  profile(slug: string): Promise<PublicBusiness> {
    return this.scope.bySlug(slug, (business) =>
      this.prisma.withCurrentTenant(async (tx) => {
        const { tenant, settings } = await this.bookable(tx, business);
        const brand = await tx.businessSetting.findUnique({
          where: { tenantId: business.id },
          select: { brandColor: true },
        });
        const branches = await tx.branch.findMany({
          where: { tenantId: business.id, status: 'ACTIVE', deletedAt: null },
          orderBy: { name: 'asc' },
        });
        return {
          slug: business.slug,
          name: tenant.name,
          brandColor: brand?.brandColor ?? null,
          currencyCode: tenant.currencyCode,
          defaultLocale: tenant.defaultLocale,
          welcomeMessage: settings.welcomeMessage,
          policy: settings.policy,
          leadTimeMinutes: settings.leadTimeMinutes,
          horizonDays: settings.horizonDays,
          cancellationHours: settings.cancellationHours,
          allowStaffChoice: settings.allowStaffChoice,
          depositMode: this.settings.paymentsAvailable ? settings.depositMode : 'NONE',
          depositValue: this.settings.paymentsAvailable ? depositValueString(settings) : null,
          branches: branches.map((b) => toPublicBranch(b, business.timezone)),
        };
      }),
    );
  }

  catalogue(slug: string, branchId: string): Promise<PublicCatalogue> {
    return this.scope.bySlug(slug, (business) =>
      this.prisma.withCurrentTenant(async (tx) => {
        const { settings } = await this.bookable(tx, business);
        await this.openBranch(tx, business, branchId);
        return { branchId, services: await this.offered(tx, business, settings, branchId) };
      }),
    );
  }

  availability(slug: string, query: PublicAvailabilityQuery): Promise<PublicSlot[]> {
    return this.scope.bySlug(slug, (business) =>
      this.prisma.withCurrentTenant(async (tx) => {
        const { settings } = await this.bookable(tx, business);
        const branch = await this.openBranch(tx, business, query.branchId);
        const timeZone = branch.timezone ?? business.timezone;
        const window = bookingWindow(new Date(), settings, timeZone);
        if (query.date > window.lastDate) return [];
        await this.assertOffered(tx, business, settings, query);
        const slots = await this.slotSearch.slots(
          tx,
          {
            branchId: branch.id,
            date: query.date,
            items: query.serviceIds.map((serviceId) => ({
              serviceId,
              employeeId: settings.allowStaffChoice ? (query.employeeId ?? null) : null,
            })),
          },
          { notBefore: window.earliest },
        );
        return slots.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt }));
      }),
    );
  }

  /**
   * Books a time for a client who identifies themselves by name and mobile.
   * The slot is searched again inside the transaction, and the database's
   * overlap constraint settles two clients taking the same time at once.
   * With a deposit due, the booking waits for payment and the time is held
   * until `holdExpiresAt`; the client is told it is confirmed only once paid.
   */
  book(slug: string, dto: PublicBookingDto): Promise<OnlineBookingCreated> {
    // Bots fill every field; people never see this one.
    if (dto.website) throw businessRule('REJECTED', 'This booking could not be accepted');
    return this.scope.bySlug(slug, async (business) => {
      const result = await this.prisma.withTenant(
        business.id,
        async (tx) => {
          const { tenant, settings } = await this.bookable(tx, business);
          const branch = await this.openBranch(tx, business, dto.branchId);
          const timeZone = branch.timezone ?? business.timezone;
          const now = new Date();
          const startsAt = new Date(dto.startsAt);
          if (!isWithinBookingWindow(startsAt, now, settings, timeZone)) {
            throw businessRule(
              'OUTSIDE_BOOKING_WINDOW',
              'This time can no longer be booked online',
            );
          }
          await this.assertOffered(tx, business, settings, dto);

          const { customer } = await this.customers.identifyOnlineClient(
            tx,
            selfIdentified(dto.client, dto.consent, dto.locale),
          );
          await this.assertUnderLimit(tx, business.id, customer.phone, now);

          const slots = await this.slotSearch.slots(
            tx,
            {
              branchId: branch.id,
              date: dto.date,
              items: dto.serviceIds.map((serviceId) => ({
                serviceId,
                employeeId: settings.allowStaffChoice ? (dto.employeeId ?? null) : null,
              })),
            },
            { notBefore: new Date(Math.max(now.getTime(), startsAt.getTime())) },
          );
          const slot = slots.find((s) => new Date(s.startsAt).getTime() === startsAt.getTime());
          if (!slot) {
            throw conflict('SLOT_TAKEN', 'This time was just taken. Please choose another.');
          }

          const catalogue = await this.services.forBooking(tx, branch.id, dto.serviceIds);
          const total = sumMoney(dto.serviceIds.map((id) => catalogue.get(id)!.price.toFixed(2)));
          const deposit = this.depositFor(settings, total);

          const booked = await this.appointments.book(
            tx,
            {
              branchId: branch.id,
              customerId: customer.id,
              source: 'ONLINE',
              notes: dto.notes ?? null,
              items: slot.items.map((item) => ({
                serviceId: item.serviceId,
                employeeId: item.employeeId,
                resourceId: item.resourceId,
                startsAt: item.startsAt,
              })),
            },
            { publish: deposit === null },
          );

          const reference = await this.newReference(tx, business.id);
          const holdExpiresAt =
            deposit === null
              ? null
              : new Date(now.getTime() + settings.depositHoldMinutes * 60_000);
          const booking = await tx.onlineBooking.create({
            data: {
              tenantId: business.id,
              branchId: branch.id,
              appointmentId: booked.row.id,
              customerId: customer.id,
              reference,
              status: deposit === null ? 'CONFIRMED' : 'PENDING_PAYMENT',
              holdExpiresAt,
              confirmedAt: deposit === null ? now : null,
            },
          });
          if (deposit !== null) {
            await tx.bookingDeposit.create({
              data: {
                tenantId: business.id,
                onlineBookingId: booking.id,
                branchId: branch.id,
                customerId: customer.id,
                amount: deposit,
                currencyCode: tenant.currencyCode,
                provider: this.gateway.name,
              },
            });
          }
          await this.audit.record(tx, {
            action: 'online-booking.created',
            entityType: 'online_booking',
            entityId: booking.id,
            after: {
              reference,
              appointmentId: booked.row.id,
              customerId: customer.id,
              status: booking.status,
              deposit,
            },
          });
          const row = await this.find(tx, business.id, booking.id);
          return { row, emit: booked.emit, tenant, settings };
        },
        { timeoutMs: 30_000 },
      );
      result.emit();
      const token = this.links.token({ tenantId: business.id, onlineBookingId: result.row.id });
      return {
        ...this.view(business, result.tenant, result.settings, result.row, token),
        manageToken: token,
      };
    });
  }

  /** The booking behind a client's private link. */
  open(token: string): Promise<OnlineBookingView> {
    return this.withLink(token, (tx, business, booking) =>
      this.context(tx, business).then(({ tenant, settings }) =>
        this.view(business, tenant, settings, booking, token),
      ),
    );
  }

  /**
   * The client cancels through their link, up to `cancellationHours` before
   * the start. A paid deposit stays with the business as the client's
   * credit (used at the till or refunded by staff, BR-OB3).
   */
  async cancel(token: string): Promise<OnlineBookingView> {
    const result = await this.withLink(token, async (tx, business, booking) => {
      const { tenant, settings } = await this.context(tx, business);
      const now = new Date();
      if (!['PENDING_PAYMENT', 'CONFIRMED'].includes(booking.status)) {
        throw conflict('NOT_CANCELLABLE', 'This booking is no longer active');
      }
      if (!['BOOKED', 'CONFIRMED'].includes(booking.appointment.status)) {
        throw conflict('NOT_CANCELLABLE', 'This booking can no longer be cancelled online');
      }
      if (!canCancelOnline(booking.appointment.startsAt, now, settings.cancellationHours)) {
        throw businessRule(
          'CANCELLATION_TOO_LATE',
          `Online cancellation closes ${settings.cancellationHours} hours before the appointment. Please call the salon.`,
        );
      }
      const cancelled = await this.appointments.transitionIn(
        tx,
        booking.appointmentId,
        'CANCELLED',
        'Cancelled online by the client',
      );
      await tx.onlineBooking.update({
        where: { id: booking.id },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
      const deposit = booking.deposit;
      if (deposit && (deposit.status === 'PENDING' || deposit.status === 'FAILED')) {
        await tx.bookingDeposit.update({ where: { id: deposit.id }, data: { status: 'EXPIRED' } });
      }
      const paid = deposit?.status === 'PAID';
      await this.staff.post(tx, business.id, {
        kind: 'ONLINE_BOOKING',
        permission: 'appointments.view',
        branchId: booking.branchId,
        title: `${booking.customer.fullName} cancelled online (${formatBookingReference(booking.reference)})`,
        body: paid
          ? `The deposit of ${tenant.currencyCode} ${deposit.amount.toFixed(2)} was paid: it can be used at the till or refunded.`
          : 'The time is free again.',
        link: '/appointments',
        dedupeKey: `online-booking.cancelled:${booking.id}`,
      });
      await this.audit.record(tx, {
        action: 'online-booking.cancelled',
        entityType: 'online_booking',
        entityId: booking.id,
        before: { status: booking.status },
        after: { status: 'CANCELLED' },
      });
      const row = await this.find(tx, business.id, booking.id);
      return { view: this.view(business, tenant, settings, row, token), emit: cancelled.emit };
    });
    result.emit();
    return result.view;
  }

  // ---------------------------------------------------------------------------

  /** The checkout for a deposit still awaited, or null. */
  checkout(
    business: BookableBusiness,
    tenant: { name: string },
    row: BookingRow,
    token: string,
  ): HostedCheckout | null {
    const deposit = row.deposit;
    if (!deposit || row.status !== 'PENDING_PAYMENT') return null;
    if (deposit.status !== 'PENDING' && deposit.status !== 'FAILED') return null;
    if (row.holdExpiresAt && row.holdExpiresAt <= new Date()) return null;
    const returnUrl = this.links.url(business.slug, token);
    const api = this.config.get('API_PUBLIC_URL').replace(/\/$/, '');
    return this.gateway.checkout({
      orderId: deposit.id,
      amount: deposit.amount.toFixed(2),
      currency: deposit.currencyCode,
      description: `${tenant.name}: deposit for booking ${formatBookingReference(row.reference)}`,
      returnUrl,
      cancelUrl: returnUrl,
      notifyUrl: `${api}/${API_PREFIX}/v${API_DEFAULT_VERSION}/webhooks/payments/${this.gateway.name}`,
      customer: checkoutCustomer(row, business),
    });
  }

  private view(
    business: BookableBusiness,
    tenant: { name: string; currencyCode: string; defaultLocale: string },
    settings: EffectiveSettings,
    row: BookingRow,
    token: string,
  ): OnlineBookingView {
    const lines = row.appointment.lines;
    const standing =
      ['PENDING_PAYMENT', 'CONFIRMED'].includes(row.status) &&
      ['BOOKED', 'CONFIRMED'].includes(row.appointment.status);
    return {
      reference: row.reference,
      status: row.status,
      businessName: tenant.name,
      locale: tenant.defaultLocale,
      branch: toPublicBranch(row.branch, business.timezone),
      customerName: row.customer.fullName,
      startsAt: row.appointment.startsAt.toISOString(),
      endsAt: row.appointment.endsAt.toISOString(),
      services: lines.map((line) => ({
        name: line.service.name,
        staff: line.employee.fullName,
        startsAt: line.startsAt.toISOString(),
        durationMinutes: Math.round((line.endsAt.getTime() - line.startsAt.getTime()) / 60_000),
      })),
      total: sumMoney(lines.map((l) => l.price.toFixed(2))),
      currencyCode: tenant.currencyCode,
      deposit: row.deposit
        ? {
            amount: row.deposit.amount.toFixed(2),
            status: row.deposit.status,
            paidAt: row.deposit.paidAt?.toISOString() ?? null,
          }
        : null,
      holdExpiresAt:
        row.status === 'PENDING_PAYMENT' ? (row.holdExpiresAt?.toISOString() ?? null) : null,
      payment: this.checkout(business, tenant, row, token),
      canCancel:
        standing &&
        canCancelOnline(row.appointment.startsAt, new Date(), settings.cancellationHours),
      cancellationHours: settings.cancellationHours,
      policy: settings.policy,
    };
  }

  /** Verifies a private link and runs `work` with its booking, inside its business. */
  private async withLink<T>(
    token: string,
    work: (tx: Tx, business: BookableBusiness, booking: BookingRow) => Promise<T>,
  ): Promise<T> {
    const target = this.links.verify(token);
    if (!target) throw new NotFoundException('Booking not found');
    const result = await this.scope.byId(target.tenantId, (business) =>
      this.prisma.withCurrentTenant(async (tx) => {
        await tx.$queryRaw`SELECT id FROM online_bookings
          WHERE tenant_id = ${business.id}::uuid AND id = ${target.onlineBookingId}::uuid FOR UPDATE`;
        const booking = await tx.onlineBooking.findFirst({
          where: { tenantId: business.id, id: target.onlineBookingId },
          include: BOOKING_INCLUDE,
        });
        if (!booking) throw new NotFoundException('Booking not found');
        return { value: await work(tx, business, booking) };
      }),
    );
    if (!result) throw new NotFoundException('Booking not found');
    return result.value;
  }

  /** The business and its rules; 404 unless it takes bookings online. */
  private async bookable(tx: Tx, business: BookableBusiness): Promise<Bookable> {
    const found = await this.context(tx, business);
    if (!found.settings.enabled) throw notBookable();
    return found;
  }

  private async context(tx: Tx, business: BookableBusiness): Promise<Bookable> {
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: business.id },
      select: { name: true, currencyCode: true, defaultLocale: true },
    });
    const settings = await this.settings.effective(tx, business.id);
    return { business, tenant, settings };
  }

  private async openBranch(tx: Tx, business: BookableBusiness, branchId: string): Promise<Branch> {
    const branch = await tx.branch.findFirst({
      where: { tenantId: business.id, id: branchId, status: 'ACTIVE', deletedAt: null },
    });
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  /** The services offered online at a branch, with who performs them there. */
  private async offered(
    tx: Tx,
    business: BookableBusiness,
    settings: EffectiveSettings,
    branchId: string,
  ): Promise<PublicService[]> {
    const ids = await this.settings.serviceIds(tx, business.id);
    if (!ids.length) return [];
    const rows = await tx.service.findMany({
      where: { tenantId: business.id, id: { in: ids }, isActive: true, deletedAt: null },
      include: { category: true, branchPrices: { where: { branchId } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const skills = await tx.employeeService.findMany({
      where: {
        tenantId: business.id,
        serviceId: { in: rows.map((r) => r.id) },
        employee: { branchId, status: 'ACTIVE', bookable: true, deletedAt: null },
      },
      include: { employee: { select: { id: true, fullName: true, sortOrder: true } } },
    });
    const services: PublicService[] = [];
    for (const row of rows) {
      const staff = skills
        .filter((s) => s.serviceId === row.id)
        .map((s) => s.employee)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.fullName.localeCompare(b.fullName));
      if (!staff.length) continue; // nobody performs it here
      const local = row.branchPrices[0];
      services.push({
        id: row.id,
        name: row.name,
        description: row.description,
        categoryName: row.category?.name ?? null,
        durationMinutes: local?.durationMinutes ?? row.durationMinutes,
        price: (local?.price ?? row.price).toFixed(2),
        staff: settings.allowStaffChoice ? staff.map((e) => ({ id: e.id, name: e.fullName })) : [],
      });
    }
    return services;
  }

  /** 422 unless every service is offered online and the staff choice is allowed. */
  private async assertOffered(
    tx: Tx,
    business: BookableBusiness,
    settings: EffectiveSettings,
    query: { serviceIds: string[]; employeeId?: string },
  ): Promise<void> {
    if (query.serviceIds.length > ONLINE_BOOKING_LIMITS.maxServices) {
      throw businessRule(
        'TOO_MANY_SERVICES',
        `Book at most ${ONLINE_BOOKING_LIMITS.maxServices} services at once`,
      );
    }
    const offered = new Set(await this.settings.serviceIds(tx, business.id));
    if (!query.serviceIds.every((id) => offered.has(id))) {
      throw businessRule('NOT_OFFERED_ONLINE', 'One or more services cannot be booked online');
    }
    if (query.employeeId && !settings.allowStaffChoice) {
      throw businessRule('STAFF_CHOICE_OFF', 'This business assigns the staff member itself');
    }
  }

  /** At most a few upcoming online bookings per mobile number (anti-abuse). */
  private async assertUnderLimit(
    tx: Tx,
    tenantId: string,
    phone: string | null,
    now: Date,
  ): Promise<void> {
    if (!phone) return;
    const active = await tx.onlineBooking.count({
      where: {
        tenantId,
        status: { in: [...ACTIVE_BOOKING] },
        customer: { phone },
        appointment: { startsAt: { gt: now } },
      },
    });
    if (active >= ONLINE_BOOKING_LIMITS.maxActivePerPhone) {
      throw businessRule(
        'TOO_MANY_BOOKINGS',
        'You already have several upcoming bookings. Please call the salon to book more.',
      );
    }
  }

  private depositFor(settings: EffectiveSettings, total: string): string | null {
    if (settings.depositMode === 'NONE') return null;
    const amount = depositAmount(
      settings.depositMode,
      settings.depositValue?.toString() ?? null,
      total,
    );
    if (compareMoney(amount, '0') <= 0) return null;
    if (!this.settings.paymentsAvailable) {
      throw businessRule(
        'PAYMENTS_UNAVAILABLE',
        'Online payments are unavailable right now. Please call the salon to book.',
      );
    }
    return amount;
  }

  private async newReference(tx: Tx, tenantId: string): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      let reference = '';
      for (let i = 0; i < 8; i++) {
        reference += BOOKING_REFERENCE_ALPHABET[randomInt(BOOKING_REFERENCE_ALPHABET.length)];
      }
      const taken = await tx.onlineBooking.count({ where: { tenantId, reference } });
      if (!taken) return reference;
    }
    throw new Error('Could not pick a free booking reference');
  }

  private async find(tx: Tx, tenantId: string, id: string): Promise<BookingRow> {
    return tx.onlineBooking.findFirstOrThrow({ where: { tenantId, id }, include: BOOKING_INCLUDE });
  }
}

export function toPublicBranch(branch: Branch, businessTimezone: string): PublicBranch {
  return {
    id: branch.id,
    name: branch.name,
    addressLine1: branch.addressLine1,
    city: branch.city,
    phone: branch.phone,
    timezone: branch.timezone ?? businessTimezone,
  };
}

/** What hosted checkouts ask about the payer (PayHere requires every field). */
function checkoutCustomer(row: BookingRow, business: BookableBusiness) {
  const [firstName, ...rest] = row.customer.fullName.trim().split(/\s+/);
  return {
    firstName: firstName ?? row.customer.fullName,
    lastName: rest.join(' ') || '-',
    email: row.customer.email ?? '',
    phone: row.customer.phone ?? '',
    address: row.branch.addressLine1 ?? row.branch.name,
    city: row.branch.city ?? '-',
    country: business.countryCode === 'LK' ? 'Sri Lanka' : business.countryCode,
  };
}

function selfIdentified(client: PublicClientDto, consent: PublicConsentDto, locale?: string) {
  return {
    fullName: client.fullName,
    phone: client.phone,
    email: client.email ?? null,
    reminders: consent.reminders,
    marketing: consent.marketing,
    preferredLocale: isSupportedLocale(locale) ? locale : null,
  };
}

export { BOOKING_INCLUDE, type BookingRow };
