import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  localDate,
  pointsEarned,
  pointsForAmount,
  pointsToReverse,
  pointsValue,
  sumMoney,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import {
  type LoyaltyProgram,
  type LoyaltyTransactionType,
  Prisma,
} from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { InvoicesService } from '../sales/invoices.service.js';
import type {
  CreditedInvoice,
  InvoiceCorrection,
  InvoiceSettlementParticipant,
  SettledInvoice,
} from '../sales/sales.participants.js';
import { type LoyaltyPaymentPort, type PointsMovement, SalesPorts } from '../sales/sales.ports.js';
import { SalesSettingsService } from '../sales/sales-settings.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type {
  AdjustPointsDto,
  LoyaltyAccountQuery,
  LoyaltyAccountResponseDto,
  LoyaltyProgramResponseDto,
  UpdateLoyaltyProgramDto,
} from './dto/loyalty.dto.js';

type Tx = TenantTransaction;

/** The programme as stored, or the defaults before it is set up. */
type ProgramRow = Pick<
  LoyaltyProgram,
  'isEnabled' | 'name' | 'spendPerPoint' | 'pointValue' | 'minRedeemPoints'
> & { updatedAt: Date | null };

/** A business that has not set up its programme yet sees these (disabled). */
const DEFAULT_PROGRAM = {
  isEnabled: false,
  name: 'Rewards',
  spendPerPoint: '100.00',
  pointValue: '1.00',
  minRedeemPoints: 0,
};

/** The name of the payment method the programme manages. */
const POINTS_METHOD_NAME = 'Loyalty points';

/**
 * Loyalty (BR-P3): clients earn points on what they spend and pay with them
 * at the till. Every change is a row in the append-only loyalty_transactions
 * ledger, and the balance is its sum: each row's running balance is set by
 * the database under a per-client lock, which also refuses a redemption that
 * would overdraw it.
 *
 * - Earned when an invoice with a client is paid: one point per full
 *   `spendPerPoint` of its net sales (after discounts, before service charge
 *   and tax, vouchers excluded), less what was paid with points.
 * - Spent as a payment (method type LOYALTY_POINTS): the amount must be a
 *   whole number of points.
 * - A void takes back what the sale earned and gives back what it spent; a
 *   refund takes back earned points in proportion to the net refunded.
 *
 * A checkout port and a settlement participant of sales (ADR-018).
 */
@Injectable()
export class LoyaltyService
  implements OnModuleInit, LoyaltyPaymentPort, InvoiceSettlementParticipant
{
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
    private readonly tenants: TenantsService,
    private readonly invoices: InvoicesService,
    private readonly salesSettings: SalesSettingsService,
    private readonly ports: SalesPorts,
  ) {}

  onModuleInit(): void {
    this.ports.registerLoyalty(this);
    this.invoices.registerSettlementParticipant(this);
    // The ledger is append-only: a merge moves the balance with two entries.
    this.customers.registerMergeParticipant('loyalty', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) => {
        await this.lock(tx, tenantId, sourceId);
        const balance = await this.balance(tx, tenantId, sourceId);
        if (balance === 0) return 0;
        const businessDate = await this.today(tx);
        const entry = { tenantId, type: 'MERGE' as const, businessDate };
        await this.write(tx, {
          ...entry,
          customerId: sourceId,
          points: -balance,
          reason: 'Moved to the profile this one was merged into',
        });
        await this.write(tx, {
          ...entry,
          customerId: targetId,
          points: balance,
          reason: 'Moved from a merged duplicate profile',
        });
        return 2;
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Programme
  // ---------------------------------------------------------------------------

  getProgram(): Promise<LoyaltyProgramResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toProgramDto(await this.program(tx)));
  }

  updateProgram(dto: UpdateLoyaltyProgramDto): Promise<LoyaltyProgramResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const before = await this.program(tx);
      const row = await tx.loyaltyProgram.upsert({
        where: { tenantId },
        create: { tenantId, ...dto },
        update: dto,
      });
      await this.salesSettings.setSystemMethod(
        tx,
        'LOYALTY_POINTS',
        POINTS_METHOD_NAME,
        row.isEnabled,
      );
      const diff = diffSnapshots(programSnapshot(before), programSnapshot(row));
      if (diff) {
        await this.audit.record(tx, {
          action: 'loyalty-program.updated',
          entityType: 'loyalty-program',
          entityId: tenantId,
          ...diff,
        });
      }
      return toProgramDto(row);
    });
  }

  // ---------------------------------------------------------------------------
  // Clients' points
  // ---------------------------------------------------------------------------

  account(customerId: string, query: LoyaltyAccountQuery): Promise<LoyaltyAccountResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.customers.find(tx, customerId);
      return this.accountOf(tx, customerId, query.limit);
    });
  }

  /** Adds or takes away points by hand, with a reason. Never below zero. */
  adjust(customerId: string, dto: AdjustPointsDto): Promise<LoyaltyAccountResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      await this.customers.requireActive(tx, customerId);
      await this.lock(tx, tenantId, customerId);
      const balance = await this.balance(tx, tenantId, customerId);
      if (balance + dto.points < 0) {
        throw businessRule(
          'NOT_ENOUGH_POINTS',
          `The client has ${balance} points: at most ${Math.max(balance, 0)} can be taken away`,
        );
      }
      const entry = await this.write(tx, {
        tenantId,
        customerId,
        type: 'ADJUST',
        points: dto.points,
        reason: dto.reason,
        businessDate: await this.today(tx),
      });
      await this.audit.record(tx, {
        action: 'loyalty.adjusted',
        entityType: 'customer',
        entityId: customerId,
        before: { balance },
        after: { balance: entry.balanceAfter },
        metadata: { points: dto.points, reason: dto.reason },
      });
      return this.accountOf(tx, customerId, 50);
    });
  }

  // ---------------------------------------------------------------------------
  // Checkout port: points as a payment
  // ---------------------------------------------------------------------------

  async redeem(
    tx: Tx,
    input: PointsMovement & { customerId: string | null; amount: string; paymentId: string },
  ): Promise<number> {
    const program = await this.program(tx);
    if (!program.isEnabled) {
      throw businessRule('LOYALTY_DISABLED', 'The loyalty programme is switched off');
    }
    if (!input.customerId) {
      throw businessRule('CLIENT_REQUIRED', 'Points belong to a client: choose the client first');
    }
    const pointValue = program.pointValue.toFixed(2);
    const points = pointsForAmount(input.amount, pointValue);
    if (!points) {
      throw businessRule(
        'POINTS_NOT_WHOLE',
        `Points pay in steps of ${pointValue}: ${input.amount} is not a whole number of points`,
      );
    }
    const tenantId = RequestContext.requireTenantId();
    await this.lock(tx, tenantId, input.customerId);
    const balance = await this.balance(tx, tenantId, input.customerId);
    if (balance < program.minRedeemPoints) {
      throw businessRule(
        'BELOW_MINIMUM_POINTS',
        `Points can be used from ${program.minRedeemPoints}; the client has ${balance}`,
      );
    }
    if (balance < points) {
      throw businessRule(
        'NOT_ENOUGH_POINTS',
        `The client has ${balance} points (${pointsValue(Math.max(balance, 0), pointValue)}); ${points} are needed`,
      );
    }
    await this.write(tx, {
      tenantId,
      customerId: input.customerId,
      type: 'REDEEM',
      points: -points,
      ...movement(input),
      paymentId: input.paymentId,
    });
    return points;
  }

  async restore(
    tx: Tx,
    input: PointsMovement & { paymentId: string; reversalPaymentId: string },
  ): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    const spent = await tx.loyaltyTransaction.findFirst({
      where: { tenantId, paymentId: input.paymentId, type: 'REDEEM' },
    });
    if (!spent) return;
    await this.lock(tx, tenantId, spent.customerId);
    await this.write(tx, {
      tenantId,
      customerId: spent.customerId,
      type: 'REVERSAL',
      points: -spent.points,
      ...movement(input),
      paymentId: input.reversalPaymentId,
      reversesId: spent.id,
    });
  }

  // ---------------------------------------------------------------------------
  // Settlement participant
  // ---------------------------------------------------------------------------

  async invoicePaid(tx: Tx, invoice: SettledInvoice): Promise<void> {
    if (!invoice.customerId) return;
    const program = await this.program(tx);
    if (!program.isEnabled) return;
    const sales = sumMoney(
      invoice.lines.filter((l) => l.type !== 'GIFT_VOUCHER').map((l) => l.netAmount),
    );
    const paidWithPoints = sumMoney(
      invoice.payments.filter((p) => p.methodType === 'LOYALTY_POINTS').map((p) => p.amount),
    );
    const points = pointsEarned(
      sumMoney([sales, `-${paidWithPoints}`]),
      program.spendPerPoint.toFixed(2),
    );
    if (points <= 0) return;
    await this.lock(tx, invoice.tenantId, invoice.customerId);
    await this.write(tx, {
      tenantId: invoice.tenantId,
      customerId: invoice.customerId,
      type: 'EARN',
      points,
      baseAmount: sales,
      ...movement({ ...invoice, invoiceNumber: invoice.number }),
    });
  }

  async invoiceVoided(tx: Tx, invoice: InvoiceCorrection): Promise<void> {
    const earned = await this.earnedOn(tx, invoice);
    if (!earned || earned.left <= 0) return;
    await this.takeBack(tx, invoice, earned.entry, earned.left, null);
  }

  async invoiceCredited(tx: Tx, invoice: CreditedInvoice): Promise<void> {
    const earned = await this.earnedOn(tx, invoice);
    if (!earned || earned.left <= 0) return;
    const earlier = await tx.creditNote.findMany({
      where: {
        tenantId: invoice.tenantId,
        invoiceId: invoice.invoiceId,
        id: { not: invoice.creditNoteId },
      },
      select: { netTotal: true },
    });
    const points = Math.min(
      earned.left,
      pointsToReverse(
        earned.entry.points,
        earned.entry.baseAmount!.toFixed(2),
        sumMoney(earlier.map((c) => c.netTotal.toFixed(2))),
        sumMoney(invoice.items.map((i) => i.netAmount)),
      ),
    );
    if (points > 0) await this.takeBack(tx, invoice, earned.entry, points, invoice.creditNoteId);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** The EARN entry of an invoice and how much of it was not taken back yet. */
  private async earnedOn(tx: Tx, invoice: InvoiceCorrection) {
    const entry = await tx.loyaltyTransaction.findFirst({
      where: { tenantId: invoice.tenantId, invoiceId: invoice.invoiceId, type: 'EARN' },
      include: { reversedBy: { select: { points: true } } },
    });
    if (!entry) return null;
    return { entry, left: entry.points + entry.reversedBy.reduce((sum, r) => sum + r.points, 0) };
  }

  private async takeBack(
    tx: Tx,
    invoice: InvoiceCorrection,
    entry: { id: string; customerId: string },
    points: number,
    creditNoteId: string | null,
  ): Promise<void> {
    // The client now holding the sale (after a merge, the surviving profile).
    const customerId = invoice.customerId ?? entry.customerId;
    await this.lock(tx, invoice.tenantId, customerId);
    await this.write(tx, {
      tenantId: invoice.tenantId,
      customerId,
      type: 'REVERSAL',
      points: -points,
      ...movement({ ...invoice, invoiceNumber: invoice.number }),
      creditNoteId,
      reversesId: entry.id,
    });
  }

  /** Serialises a client's ledger (the database trigger takes the same lock). */
  private async lock(tx: Tx, tenantId: string, customerId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`loyalty:${tenantId}:${customerId}`}, 0))`;
  }

  private async balance(tx: Tx, tenantId: string, customerId: string): Promise<number> {
    const sum = await tx.loyaltyTransaction.aggregate({
      where: { tenantId, customerId },
      _sum: { points: true },
    });
    return sum._sum.points ?? 0;
  }

  private write(
    tx: Tx,
    entry: {
      tenantId: string;
      customerId: string;
      type: LoyaltyTransactionType;
      points: number;
      businessDate: string;
      baseAmount?: string;
      invoiceId?: string;
      invoiceNumber?: string;
      branchId?: string;
      paymentId?: string;
      creditNoteId?: string | null;
      reversesId?: string;
      reason?: string;
    },
  ) {
    const principal = RequestContext.principal();
    return tx.loyaltyTransaction.create({
      data: {
        ...entry,
        businessDate: dateColumn(entry.businessDate),
        actorUserId: principal?.userId ?? null,
        actorName: principal?.fullName ?? null,
      },
    });
  }

  private async accountOf(
    tx: Tx,
    customerId: string,
    limit: number,
  ): Promise<LoyaltyAccountResponseDto> {
    const tenantId = RequestContext.requireTenantId();
    const program = await this.program(tx);
    const totals = await tx.loyaltyTransaction.groupBy({
      by: ['type'],
      where: { tenantId, customerId },
      _sum: { points: true },
    });
    const sumOf = (type: LoyaltyTransactionType) =>
      totals.find((t) => t.type === type)?._sum.points ?? 0;
    const balance = totals.reduce((sum, t) => sum + (t._sum.points ?? 0), 0);
    const rows = await tx.loyaltyTransaction.findMany({
      where: { tenantId, customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return {
      customerId,
      balance,
      balanceValue: pointsValue(Math.max(balance, 0), program.pointValue.toFixed(2)),
      earned: sumOf('EARN'),
      redeemed: -sumOf('REDEEM'),
      transactions: rows.map((row) => ({
        id: row.id,
        type: row.type,
        points: row.points,
        balanceAfter: row.balanceAfter,
        invoice: row.invoiceId ? { id: row.invoiceId, number: row.invoiceNumber ?? '' } : null,
        reason: row.reason,
        actorName: row.actorName,
        businessDate: fromDateColumn(row.businessDate),
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  private async program(tx: Tx): Promise<ProgramRow> {
    const row = await tx.loyaltyProgram.findUnique({
      where: { tenantId: RequestContext.requireTenantId() },
    });
    return (
      row ?? {
        ...DEFAULT_PROGRAM,
        spendPerPoint: new Prisma.Decimal(DEFAULT_PROGRAM.spendPerPoint),
        pointValue: new Prisma.Decimal(DEFAULT_PROGRAM.pointValue),
        updatedAt: null,
      }
    );
  }

  private async today(tx: Tx): Promise<string> {
    return localDate(new Date(), await this.tenants.timezone(tx));
  }
}

/** Where a points movement happened: the sale, its branch and the business date. */
const movement = (input: PointsMovement) => ({
  invoiceId: input.invoiceId,
  invoiceNumber: input.invoiceNumber,
  branchId: input.branchId,
  businessDate: input.businessDate,
});

const programSnapshot = (row: ProgramRow) => ({
  isEnabled: row.isEnabled,
  name: row.name,
  spendPerPoint: row.spendPerPoint.toFixed(2),
  pointValue: row.pointValue.toFixed(2),
  minRedeemPoints: row.minRedeemPoints,
});

function toProgramDto(row: ProgramRow): LoyaltyProgramResponseDto {
  return { ...programSnapshot(row), updatedAt: row.updatedAt?.toISOString() ?? null };
}
