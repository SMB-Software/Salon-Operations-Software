import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { compareMoney, formatBookingReference } from '@salon/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { AuditService } from '../audit/audit.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { OutboxService } from '../jobs/outbox.service.js';
import { StaffNotificationsService } from '../notifications/staff-notifications.service.js';
import { OnlineBookingCrossTenant } from './online-booking.cross-tenant.js';
import {
  PAYMENT_GATEWAY,
  type PaymentGateway,
  type PaymentNotice,
} from './payments/payment-gateway.js';
import { PublicBookingScope } from './public-booking-scope.js';

type Tx = Prisma.TransactionClient;

/** Written when a held booking is released unpaid (the waitlist listens). */
export const ONLINE_BOOKING_EXPIRED = 'online-booking.expired';

/** What a notice did, for the provider's logs (it only needs a 200). */
export interface NoticeResult {
  received: true;
}

/**
 * Deposits in flight (BR-OB3): payment notices from the provider (the only
 * proof of payment: a browser returning to our page proves nothing) and the
 * sweep that releases times held for deposits that never came.
 */
@Injectable()
export class BookingPaymentsService implements OnModuleInit {
  private readonly logger = new Logger('OnlineBookingPayments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: PublicBookingScope,
    private readonly crossTenant: OnlineBookingCrossTenant,
    private readonly appointments: AppointmentsService,
    private readonly staff: StaffNotificationsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly jobs: JobsService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  onModuleInit(): void {
    this.jobs.registerSweep({
      name: 'online-booking-holds',
      everyMs: 2 * 60_000,
      run: (tenantId, now) => this.releaseExpiredHolds(tenantId, now),
    });
  }

  /**
   * A provider's notice about a deposit. Verified by its signature, matched
   * to the deposit by order id, and checked against the amount asked for.
   * Idempotent: providers repeat notices.
   */
  async notice(driver: string, fields: Record<string, unknown>): Promise<NoticeResult> {
    if (driver !== this.gateway.name || driver === 'none') {
      throw new NotFoundException('Unknown payment provider');
    }
    const notice = this.gateway.verifyNotice(fields);
    if (!notice) {
      this.logger.warn(`Rejected a ${driver} payment notice: bad signature or fields`);
      throw new BadRequestException('Invalid payment notice');
    }
    const tenantId = await this.crossTenant.depositTenant(notice.orderId);
    if (!tenantId) {
      this.logger.warn(`Payment notice for unknown order ${notice.orderId.slice(0, 40)}`);
      return { received: true };
    }
    // A suspended business still records money it received.
    await this.scope.byId(tenantId, () =>
      this.prisma.withCurrentTenant((tx) => this.apply(tx, tenantId, notice)),
    );
    return { received: true };
  }

  private async apply(tx: Tx, tenantId: string, notice: PaymentNotice): Promise<void> {
    await tx.$queryRaw`SELECT id FROM booking_deposits
      WHERE tenant_id = ${tenantId}::uuid AND id = ${notice.orderId}::uuid FOR UPDATE`;
    const deposit = await tx.bookingDeposit.findFirst({
      where: { tenantId, id: notice.orderId },
      include: { onlineBooking: { include: { customer: { select: { fullName: true } } } } },
    });
    if (!deposit) return;
    const booking = deposit.onlineBooking;
    const asked = deposit.amount.toFixed(2);

    if (
      notice.currency.toUpperCase() !== deposit.currencyCode ||
      compareMoney(Number(notice.amount).toFixed(2), asked) !== 0
    ) {
      this.logger.warn(
        `Payment notice for deposit ${deposit.id} does not match: ${notice.amount} ${notice.currency}`,
      );
      if (deposit.status === 'PENDING' || deposit.status === 'FAILED') {
        await tx.bookingDeposit.update({
          where: { id: deposit.id },
          data: {
            lastError: `Paid ${notice.amount} ${notice.currency}, expected ${asked} ${deposit.currencyCode}`,
          },
        });
      }
      return;
    }

    switch (notice.outcome) {
      case 'PAID': {
        if (deposit.status === 'PAID' || deposit.status === 'REFUNDED') return; // repeated
        const now = new Date();
        await tx.bookingDeposit.update({
          where: { id: deposit.id },
          data: {
            status: 'PAID',
            paidAt: now,
            providerPaymentId: notice.providerPaymentId,
            lastError: null,
          },
        });
        if (booking.status === 'PENDING_PAYMENT') {
          await tx.onlineBooking.update({
            where: { id: booking.id },
            data: { status: 'CONFIRMED', confirmedAt: now },
          });
          // The confirmation goes out now (it was held back while unpaid).
          await this.appointments.publishBooked(tx, tenantId, booking.appointmentId);
        } else {
          // Paid after the hold ran out, or after the client cancelled: the
          // money is theirs to use at the till or to have back.
          await this.staff.post(tx, tenantId, {
            kind: 'ONLINE_BOOKING',
            permission: 'sales.view',
            branchId: booking.branchId,
            title: `Late deposit from ${booking.customer.fullName} (${formatBookingReference(booking.reference)})`,
            body: `${deposit.currencyCode} ${asked} was paid after the booking had ended. Use it at the till or refund it.`,
            link: `/sales/deposits?search=${booking.reference}`,
            dedupeKey: `online-booking.late-deposit:${deposit.id}`,
          });
        }
        await this.audit.record(tx, {
          action: 'online-booking.deposit-paid',
          entityType: 'booking_deposit',
          entityId: deposit.id,
          before: { status: deposit.status },
          after: { status: 'PAID', providerPaymentId: notice.providerPaymentId },
          metadata: { provider: this.gateway.name, bookingStatus: booking.status },
        });
        return;
      }
      case 'FAILED':
      case 'CANCELLED': {
        if (deposit.status !== 'PENDING' && deposit.status !== 'FAILED') return;
        // The client may try again until the hold runs out.
        await tx.bookingDeposit.update({
          where: { id: deposit.id },
          data: {
            status: 'FAILED',
            lastError: (notice.message ?? `Payment ${notice.outcome.toLowerCase()}`).slice(0, 255),
          },
        });
        return;
      }
      case 'CHARGED_BACK': {
        await this.staff.post(tx, tenantId, {
          kind: 'ONLINE_BOOKING',
          permission: 'sales.view',
          branchId: booking.branchId,
          title: `Deposit charged back (${formatBookingReference(booking.reference)})`,
          body: `${booking.customer.fullName}'s bank reversed the deposit of ${deposit.currencyCode} ${asked}.`,
          link: `/sales/deposits?search=${booking.reference}`,
          dedupeKey: `online-booking.chargeback:${deposit.id}`,
        });
        await this.audit.record(tx, {
          action: 'online-booking.deposit-charged-back',
          entityType: 'booking_deposit',
          entityId: deposit.id,
          metadata: { provider: this.gateway.name },
        });
        return;
      }
      case 'PENDING':
        return;
    }
  }

  /**
   * Releases times held for deposits not paid in time: the booking expires,
   * the appointment is cancelled without telling the client (it was never
   * confirmed to them), and the waitlist hears that a time opened up.
   */
  async releaseExpiredHolds(tenantId: string, now: Date): Promise<number> {
    const released = await this.scope.byId(tenantId, () =>
      this.prisma.withTenant(
        tenantId,
        async (tx) => {
          const due = await tx.onlineBooking.findMany({
            where: { tenantId, status: 'PENDING_PAYMENT', holdExpiresAt: { lte: now } },
            select: { id: true },
            orderBy: { holdExpiresAt: 'asc' },
            take: 100,
          });
          let count = 0;
          for (const { id } of due) {
            await tx.$queryRaw`SELECT id FROM online_bookings
              WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
            const booking = await tx.onlineBooking.findFirst({
              where: { tenantId, id },
              include: { deposit: true, appointment: { select: { status: true } } },
            });
            if (!booking || booking.status !== 'PENDING_PAYMENT') continue;
            if (booking.deposit?.status === 'PAID') continue; // the notice won the race
            await tx.onlineBooking.update({ where: { id }, data: { status: 'EXPIRED' } });
            if (booking.deposit && ['PENDING', 'FAILED'].includes(booking.deposit.status)) {
              await tx.bookingDeposit.update({
                where: { id: booking.deposit.id },
                data: { status: 'EXPIRED' },
              });
            }
            if (['BOOKED', 'CONFIRMED'].includes(booking.appointment.status)) {
              await this.appointments.transitionIn(
                tx,
                booking.appointmentId,
                'CANCELLED',
                'Deposit not paid in time',
                { publish: false },
              );
              await this.outbox.publish(tx, {
                type: ONLINE_BOOKING_EXPIRED,
                tenantId,
                aggregateId: booking.appointmentId,
                payload: {
                  appointmentId: booking.appointmentId,
                  branchId: booking.branchId,
                },
              });
            }
            await this.audit.record(tx, {
              action: 'online-booking.expired',
              entityType: 'online_booking',
              entityId: id,
              before: { status: 'PENDING_PAYMENT' },
              after: { status: 'EXPIRED' },
            });
            count++;
          }
          return count;
        },
        { timeoutMs: 60_000 },
      ),
    );
    return released ?? 0;
  }
}
