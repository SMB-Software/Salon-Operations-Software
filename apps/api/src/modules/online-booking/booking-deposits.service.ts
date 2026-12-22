import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import {
  type AppointmentOnlineBooking,
  type BookingDeposit,
  compareMoney,
  depositRemaining,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { SalesPorts } from '../sales/sales.ports.js';
import type { ListDepositsQuery, RefundDepositDto } from './dto/online-booking.dto.js';

type Tx = Prisma.TransactionClient;

const DEPOSIT_INCLUDE = {
  onlineBooking: {
    select: { reference: true, appointmentId: true, appointment: { select: { startsAt: true } } },
  },
  customer: { select: { id: true, fullName: true, phone: true } },
} satisfies Prisma.BookingDepositInclude;

type DepositRow = Prisma.BookingDepositGetPayload<{ include: typeof DEPOSIT_INCLUDE }>;

const money = (value: Prisma.Decimal): string => value.toFixed(2);

/**
 * Deposits paid online (BR-OB3): the ledger of what was applied at the till,
 * the till's payment port (an ONLINE_DEPOSIT payment draws on a deposit), and
 * refunds made outside the system (the provider's dashboard) recorded here.
 * The database checks the balance at commit (payments_deposit_balance).
 */
@Injectable()
export class BookingDepositsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ports: SalesPorts,
    private readonly customers: CustomersService,
  ) {}

  onModuleInit(): void {
    this.ports.registerDeposits({
      lockForUse: (tx, input) => this.lockForUse(tx, input),
    });
    this.customers.registerMergeParticipant('online-bookings', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) => {
        const bookings = await tx.onlineBooking.updateMany({
          where: { tenantId, customerId: sourceId },
          data: { customerId: targetId },
        });
        const deposits = await tx.bookingDeposit.updateMany({
          where: { tenantId, customerId: sourceId },
          data: { customerId: targetId },
        });
        return bookings.count + deposits.count;
      },
    });
  }

  list(query: ListDepositsQuery): Promise<PaginatedResult<BookingDeposit>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
      const where: Prisma.BookingDepositWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.branchId
          ? { branchId: query.branchId }
          : allowed
            ? { branchId: { in: [...allowed] } }
            : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.usable
          ? { status: 'PAID' as const }
          : query.status?.length
            ? { status: { in: query.status } }
            : {}),
        ...(query.search?.trim()
          ? {
              OR: [
                {
                  onlineBooking: {
                    reference: { contains: query.search.trim().replace(/-/g, '').toUpperCase() },
                  },
                },
                { customer: { fullName: { contains: query.search.trim(), mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const rows = await tx.bookingDeposit.findMany({
        where,
        include: DEPOSIT_INCLUDE,
        orderBy: [{ createdAt: query.order }, { id: 'asc' }],
        // "usable" is filtered after the ledger is read, so it is not paged.
        ...(query.usable ? {} : { skip: query.skip, take: query.pageSize }),
      });
      const applied = await this.applied(
        tx,
        rows.map((r) => r.id),
      );
      let items = rows.map((row) => toDeposit(row, applied.get(row.id) ?? '0.00'));
      if (query.usable) {
        items = items.filter((d) => compareMoney(d.remaining, '0') > 0);
        return PaginatedResult.of(
          items.slice(query.skip, query.skip + query.pageSize),
          items.length,
          query,
        );
      }
      return PaginatedResult.of(items, await tx.bookingDeposit.count({ where }), query);
    });
  }

  /**
   * Records that what is left of a paid deposit was refunded (through the
   * payment provider). Only the unused part: what was applied at the till is
   * refunded through the invoice's credit note.
   */
  refund(id: string, dto: RefundDepositDto): Promise<BookingDeposit> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const row = await this.lock(tx, id);
      RequestContext.assertBranchAccess(row.branchId);
      if (row.status !== 'PAID') {
        throw conflict('DEPOSIT_NOT_PAID', 'Only a paid deposit can be refunded');
      }
      const applied = (await this.applied(tx, [id])).get(id) ?? '0.00';
      const remaining = depositRemaining({
        amount: money(row.amount),
        applied,
        refunded: money(row.refundedAmount),
      });
      if (compareMoney(remaining, '0') <= 0) {
        throw businessRule('DEPOSIT_USED', 'Nothing is left of this deposit to refund');
      }
      const actor = RequestContext.actor();
      const updated = await tx.bookingDeposit.update({
        where: { id },
        data: {
          status: 'REFUNDED',
          refundedAmount: row.refundedAmount.add(remaining),
          refundedAt: new Date(),
          refundReference: dto.reference ?? null,
          refundedById: actor.userId,
          refundedByName: actor.name,
        },
        include: DEPOSIT_INCLUDE,
      });
      await this.audit.record(tx, {
        action: 'online-booking.deposit-refunded',
        entityType: 'booking_deposit',
        entityId: id,
        before: { status: row.status, refundedAmount: money(row.refundedAmount) },
        after: { status: 'REFUNDED', refundedAmount: money(updated.refundedAmount) },
        metadata: { amount: remaining, reference: dto.reference ?? null, tenantId },
      });
      return toDeposit(updated, applied);
    });
  }

  /** The online booking behind an appointment (the appointment sheet), or null. */
  forAppointment(appointmentId: string): Promise<AppointmentOnlineBooking | null> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const booking = await tx.onlineBooking.findFirst({
        where: { tenantId, appointmentId },
        include: { deposit: { include: DEPOSIT_INCLUDE } },
      });
      if (!booking) return null;
      RequestContext.assertBranchAccess(booking.branchId);
      const deposit = booking.deposit
        ? toDeposit(
            booking.deposit,
            (await this.applied(tx, [booking.deposit.id])).get(booking.deposit.id) ?? '0.00',
          )
        : null;
      return {
        id: booking.id,
        reference: booking.reference,
        status: booking.status,
        holdExpiresAt: booking.holdExpiresAt?.toISOString() ?? null,
        deposit,
        createdAt: booking.createdAt.toISOString(),
      };
    });
  }

  /** Σ ONLINE_DEPOSIT payments − Σ their reversals, per deposit. */
  async applied(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const sums = await tx.payment.groupBy({
      by: ['bookingDepositId', 'kind'],
      where: { tenantId: RequestContext.requireTenantId(), bookingDepositId: { in: [...ids] } },
      _sum: { amount: true },
    });
    const out = new Map<string, Prisma.Decimal>();
    for (const sum of sums) {
      const id = sum.bookingDepositId!;
      const amount = sum._sum.amount;
      if (!amount) continue;
      const signed = sum.kind === 'PAYMENT' ? amount : amount.negated();
      out.set(id, out.has(id) ? out.get(id)!.add(signed) : signed);
    }
    return new Map([...out].map(([id, value]) => [id, money(value)]));
  }

  private async lock(tx: Tx, id: string) {
    const tenantId = RequestContext.requireTenantId();
    await tx.$queryRaw`SELECT id FROM booking_deposits
      WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const row = await tx.bookingDeposit.findFirst({ where: { tenantId, id } });
    if (!row) throw new NotFoundException('Deposit not found');
    return row;
  }

  /** The till's check before an ONLINE_DEPOSIT payment (the database checks again at commit). */
  private async lockForUse(
    tx: Tx,
    input: { bookingDepositId: string | undefined; customerId: string | null; amount: string },
  ): Promise<void> {
    if (!input.bookingDepositId) {
      throw businessRule('DEPOSIT_REQUIRED', 'Choose the online deposit to use');
    }
    const id = input.bookingDepositId;
    const row = await this.lock(tx, id).catch(() => null);
    if (!row || !input.customerId || row.customerId !== input.customerId) {
      throw businessRule('DEPOSIT_NOT_FOUND', "This deposit is not the invoice's client's");
    }
    if (row.status !== 'PAID') {
      throw businessRule('DEPOSIT_NOT_PAID', 'This deposit was not paid');
    }
    const remaining = depositRemaining({
      amount: money(row.amount),
      applied: (await this.applied(tx, [id])).get(id) ?? '0.00',
      refunded: money(row.refundedAmount),
    });
    if (compareMoney(input.amount, remaining) > 0) {
      throw businessRule('DEPOSIT_EXCEEDED', `Only ${remaining} is left of this deposit`);
    }
  }
}

export function toDeposit(row: DepositRow, applied: string): BookingDeposit {
  const amount = money(row.amount);
  const refunded = money(row.refundedAmount);
  return {
    id: row.id,
    onlineBookingId: row.onlineBookingId,
    reference: row.onlineBooking.reference,
    appointmentId: row.onlineBooking.appointmentId,
    appointmentStartsAt: row.onlineBooking.appointment.startsAt.toISOString(),
    branchId: row.branchId,
    customer: { id: row.customer.id, fullName: row.customer.fullName, phone: row.customer.phone },
    amount,
    applied,
    refunded,
    remaining:
      row.status === 'PAID' || row.status === 'REFUNDED'
        ? depositRemaining({ amount, applied, refunded })
        : '0.00',
    currencyCode: row.currencyCode,
    status: row.status,
    provider: row.provider,
    providerPaymentId: row.providerPaymentId,
    paidAt: row.paidAt?.toISOString() ?? null,
    refundedAt: row.refundedAt?.toISOString() ?? null,
    refundReference: row.refundReference,
    createdAt: row.createdAt.toISOString(),
  };
}

export { DEPOSIT_INCLUDE };
