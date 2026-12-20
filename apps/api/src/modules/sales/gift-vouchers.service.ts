import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import {
  type GiftVoucher,
  type GiftVoucherTransactionType,
  Prisma,
} from '../../generated/prisma/client.js';
import type {
  GiftVoucherDetailResponseDto,
  GiftVoucherResponseDto,
  ListGiftVouchersQuery,
} from './dto/sales.dto.js';
import { generateVoucherCode, normaliseVoucherCode } from './numbering.js';

type Tx = TenantTransaction;

const VOUCHER_INCLUDE = {
  customer: { select: { id: true, fullName: true, phone: true, email: true } },
  invoice: { select: { id: true, number: true } },
} as const satisfies Prisma.GiftVoucherInclude;

type VoucherRow = Prisma.GiftVoucherGetPayload<{ include: typeof VOUCHER_INCLUDE }>;

/**
 * Gift vouchers (G-3): sold as an invoice line, redeemed as a payment method
 * at any branch of the business. The balance is kept on the voucher and every
 * change is a row in its append-only ledger. A voucher becomes usable when
 * the invoice that sold it is paid, and is voided with that invoice (only if
 * it was never used).
 */
@Injectable()
export class GiftVouchersService {
  constructor(private readonly prisma: PrismaService) {}

  list(query: ListGiftVouchersQuery): Promise<PaginatedResult<GiftVoucherResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const term = query.search?.trim();
      const code = term ? normaliseVoucherCode(term) : '';
      const where: Prisma.GiftVoucherWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.status ? { status: query.status } : {}),
        ...(term
          ? {
              OR: [
                ...(code ? [{ code: { contains: code } }] : []),
                { recipientName: { contains: term, mode: 'insensitive' } },
                { customer: { fullName: { contains: term, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const rows = await tx.giftVoucher.findMany({
        where,
        include: VOUCHER_INCLUDE,
        orderBy: [{ createdAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.giftVoucher.count({ where });
      return PaginatedResult.of(rows.map(toVoucherDto), total, query);
    });
  }

  get(id: string): Promise<GiftVoucherDetailResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await tx.giftVoucher.findFirst({
        where: { id, tenantId: RequestContext.requireTenantId() },
        include: VOUCHER_INCLUDE,
      });
      if (!row) throw new NotFoundException('Gift voucher not found');
      return this.withTransactions(tx, row);
    });
  }

  /** Balance check at the till by code. 404 for unknown codes. */
  lookup(code: string): Promise<GiftVoucherDetailResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await tx.giftVoucher.findFirst({
        where: { tenantId: RequestContext.requireTenantId(), code: normaliseVoucherCode(code) },
        include: VOUCHER_INCLUDE,
      });
      if (!row) throw new NotFoundException('No gift voucher has this code');
      return this.withTransactions(tx, row);
    });
  }

  // --- Used by checkout, inside its transaction -------------------------------------

  /** Creates the voucher a GIFT_VOUCHER line sells (PENDING until the invoice is paid). */
  async issue(
    tx: Tx,
    input: {
      branchId: string;
      amount: Prisma.Decimal;
      expiresOn: string | null;
      customerId: string | null;
      recipientName: string | null;
      invoiceId: string;
      invoiceItemId: string;
    },
  ): Promise<GiftVoucher> {
    const tenantId = RequestContext.requireTenantId();
    let code = generateVoucherCode();
    // ~59 bits of randomness: a clash is unlikely, but cheap to rule out.
    while (await tx.giftVoucher.count({ where: { tenantId, code } })) code = generateVoucherCode();
    const voucher = await tx.giftVoucher.create({
      data: {
        tenantId,
        branchId: input.branchId,
        code,
        initialAmount: input.amount,
        balance: input.amount,
        expiresOn: input.expiresOn ? dateColumn(input.expiresOn) : null,
        customerId: input.customerId,
        recipientName: input.recipientName,
        invoiceId: input.invoiceId,
        invoiceItemId: input.invoiceItemId,
      },
    });
    await this.ledger(tx, voucher, 'ISSUE', input.amount, voucher.balance, {
      invoiceId: input.invoiceId,
    });
    return voucher;
  }

  /**
   * Locks a voucher for a redemption of `amount` on `businessDate` and checks
   * it can pay: active, not expired, enough balance, not sold on this invoice.
   */
  async lockForRedemption(
    tx: Tx,
    rawCode: string | undefined,
    amount: Prisma.Decimal,
    businessDate: string,
    invoiceId: string,
  ): Promise<GiftVoucher> {
    const code = normaliseVoucherCode(rawCode ?? '');
    if (!code) throw businessRule('VOUCHER_CODE_REQUIRED', 'Enter the gift voucher code');
    const tenantId = RequestContext.requireTenantId();
    await tx.$queryRaw`SELECT id FROM gift_vouchers
      WHERE tenant_id = ${tenantId}::uuid AND code = ${code} FOR UPDATE`;
    const voucher = await tx.giftVoucher.findFirst({ where: { tenantId, code } });
    if (!voucher) throw businessRule('UNKNOWN_VOUCHER', 'No gift voucher has this code');
    if (voucher.invoiceId === invoiceId) {
      throw businessRule('VOUCHER_NOT_ACTIVE', 'A voucher cannot pay for its own sale');
    }
    if (voucher.status !== 'ACTIVE') {
      throw businessRule(
        'VOUCHER_NOT_ACTIVE',
        voucher.status === 'VOID'
          ? 'This gift voucher was cancelled'
          : 'This gift voucher is not paid for yet',
      );
    }
    if (voucher.expiresOn && fromDateColumn(voucher.expiresOn) < businessDate) {
      throw businessRule('VOUCHER_EXPIRED', 'This gift voucher has expired');
    }
    if (voucher.balance.lessThan(amount)) {
      throw businessRule(
        'VOUCHER_BALANCE_TOO_LOW',
        `This gift voucher has only ${voucher.balance.toFixed(2)} left`,
      );
    }
    return voucher;
  }

  /** Takes `amount` off a locked voucher for a payment. */
  async redeem(
    tx: Tx,
    voucher: GiftVoucher,
    amount: Prisma.Decimal,
    refs: { invoiceId: string; paymentId: string },
  ): Promise<void> {
    const updated = await tx.giftVoucher.update({
      where: { id: voucher.id },
      data: { balance: { decrement: amount } },
    });
    await this.ledger(tx, updated, 'REDEEM', amount, updated.balance, refs);
  }

  /** Gives `amount` back to a voucher (its payment was reversed by a void). */
  async restore(
    tx: Tx,
    voucherId: string,
    amount: Prisma.Decimal,
    refs: { invoiceId: string; paymentId: string },
  ): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    await tx.$queryRaw`SELECT id FROM gift_vouchers
      WHERE tenant_id = ${tenantId}::uuid AND id = ${voucherId}::uuid FOR UPDATE`;
    const voucher = await tx.giftVoucher.findFirstOrThrow({ where: { tenantId, id: voucherId } });
    if (voucher.status === 'VOID') {
      throw businessRule('VOUCHER_NOT_ACTIVE', 'A voucher used on this invoice was cancelled');
    }
    const updated = await tx.giftVoucher.update({
      where: { id: voucherId },
      data: { balance: { increment: amount } },
    });
    await this.ledger(tx, updated, 'RESTORE', amount, updated.balance, refs);
  }

  /** The invoice that sold these vouchers is paid: they can be used. */
  async activateForInvoice(tx: Tx, invoiceId: string): Promise<void> {
    await tx.giftVoucher.updateMany({
      where: { tenantId: RequestContext.requireTenantId(), invoiceId, status: 'PENDING' },
      data: { status: 'ACTIVE' },
    });
  }

  /** The invoice that sold these vouchers is voided: so are they, if never used. */
  async voidForInvoice(tx: Tx, invoiceId: string): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    await tx.$queryRaw`SELECT id FROM gift_vouchers
      WHERE tenant_id = ${tenantId}::uuid AND invoice_id = ${invoiceId}::uuid FOR UPDATE`;
    const vouchers = await tx.giftVoucher.findMany({ where: { tenantId, invoiceId } });
    for (const voucher of vouchers) {
      if (!voucher.balance.equals(voucher.initialAmount)) {
        throw businessRule(
          'VOUCHER_USED',
          `Gift voucher ${voucher.code} sold on this invoice was already used, so it can't be voided`,
        );
      }
      const updated = await tx.giftVoucher.update({
        where: { id: voucher.id },
        data: { status: 'VOID', balance: 0 },
      });
      await this.ledger(tx, updated, 'VOID', voucher.balance, updated.balance, { invoiceId });
    }
  }

  private async ledger(
    tx: Tx,
    voucher: GiftVoucher,
    type: GiftVoucherTransactionType,
    amount: Prisma.Decimal,
    balanceAfter: Prisma.Decimal,
    refs: { invoiceId?: string; paymentId?: string },
  ): Promise<void> {
    const principal = RequestContext.requirePrincipal();
    await tx.giftVoucherTransaction.create({
      data: {
        tenantId: voucher.tenantId,
        giftVoucherId: voucher.id,
        type,
        amount,
        balanceAfter,
        invoiceId: refs.invoiceId ?? null,
        paymentId: refs.paymentId ?? null,
        actorUserId: principal.userId,
        actorName: principal.fullName,
      },
    });
  }

  private async withTransactions(tx: Tx, row: VoucherRow): Promise<GiftVoucherDetailResponseDto> {
    const entries = await tx.giftVoucherTransaction.findMany({
      where: { tenantId: row.tenantId, giftVoucherId: row.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const invoiceIds = [...new Set(entries.flatMap((e) => (e.invoiceId ? [e.invoiceId] : [])))];
    const invoices = await tx.invoice.findMany({
      where: { tenantId: row.tenantId, id: { in: invoiceIds } },
      select: { id: true, number: true },
    });
    const numbers = new Map(invoices.map((i) => [i.id, i.number]));
    return {
      ...toVoucherDto(row),
      transactions: entries.map((e) => ({
        id: e.id,
        type: e.type,
        amount: e.amount.toFixed(2),
        balanceAfter: e.balanceAfter.toFixed(2),
        invoice: e.invoiceId ? { id: e.invoiceId, number: numbers.get(e.invoiceId) ?? '' } : null,
        actorName: e.actorName,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }
}

export function toVoucherDto(row: VoucherRow): GiftVoucherResponseDto {
  return {
    id: row.id,
    code: row.code,
    branchId: row.branchId,
    status: row.status,
    initialAmount: row.initialAmount.toFixed(2),
    balance: row.balance.toFixed(2),
    expiresOn: row.expiresOn ? fromDateColumn(row.expiresOn) : null,
    customer: row.customer,
    recipientName: row.recipientName,
    soldInvoice: row.invoice,
    createdAt: row.createdAt.toISOString(),
  };
}
