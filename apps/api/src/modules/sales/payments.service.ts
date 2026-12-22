import { Injectable } from '@nestjs/common';
import { localDate } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { dateColumn } from '../../common/validation/operations.validators.js';
import type { TenantTransaction } from '../../database/prisma.service.js';
import { type Invoice, type PaymentMethod, Prisma } from '../../generated/prisma/client.js';
import { CashDrawerService } from './cash-drawer.service.js';
import type { PaymentInputDto, RefundPaymentDto } from './dto/sales.dto.js';
import { GiftVouchersService } from './gift-vouchers.service.js';
import { SalesPorts } from './sales.ports.js';
import { SalesSettingsService } from './sales-settings.service.js';

type Tx = TenantTransaction;

/** Where the money moves: the branch and its local business date. */
export interface Till {
  branchId: string;
  timeZone: string;
}

/**
 * Money in and out of invoices (BR-S4), inside the caller's transaction.
 * Split payments are several rows; partial payments leave a balance due.
 * Cash goes through the open cash drawer session, gift vouchers through their
 * ledger, loyalty points through the client's points ledger (Phase 5), online
 * deposits through the deposit they name (Phase 9). Rows
 * are never changed afterwards: a void writes reversing refunds.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly settings: SalesSettingsService,
    private readonly drawer: CashDrawerService,
    private readonly vouchers: GiftVouchersService,
    private readonly ports: SalesPorts,
  ) {}

  /**
   * Takes payments for an invoice and updates its paid amount and status.
   * An invoice with nothing left to pay (or a zero total) becomes PAID.
   * Returns true when this made the invoice PAID.
   */
  async receive(
    tx: Tx,
    invoice: Invoice,
    inputs: readonly PaymentInputDto[],
    till: Till,
  ): Promise<boolean> {
    const due = invoice.total.plus(invoice.tipTotal).minus(invoice.amountPaid);
    const total = inputs.reduce((sum, p) => sum.plus(p.amount), new Prisma.Decimal(0));
    if (total.greaterThan(due)) {
      throw businessRule(
        'OVERPAYMENT',
        `The payments add up to more than the ${due.toFixed(2)} due. Give change on cash instead.`,
      );
    }
    const methods = await this.methods(tx, inputs);
    const businessDate = localDate(new Date(), till.timeZone);
    const cashSession = [...methods.values()].some((m) => m.type === 'CASH')
      ? await this.drawer.requireOpen(tx, till.branchId)
      : null;
    const principal = RequestContext.requirePrincipal();

    for (const input of inputs) {
      const method = methods.get(input.methodId)!;
      const amount = new Prisma.Decimal(input.amount);
      let tendered: Prisma.Decimal | null = null;
      if (method.type === 'CASH' && input.tenderedAmount) {
        tendered = new Prisma.Decimal(input.tenderedAmount);
        if (tendered.lessThan(amount)) {
          throw businessRule('TENDERED_TOO_LOW', 'The cash handed over is less than the amount');
        }
      }
      if (method.type === 'ONLINE_DEPOSIT') {
        await this.ports.deposits().lockForUse(tx, {
          bookingDepositId: input.bookingDepositId,
          customerId: invoice.customerId,
          amount: amount.toFixed(2),
        });
      }
      const voucher =
        method.type === 'GIFT_VOUCHER'
          ? await this.vouchers.lockForRedemption(
              tx,
              input.giftVoucherCode,
              amount,
              businessDate,
              invoice.id,
            )
          : null;
      const payment = await tx.payment.create({
        data: {
          tenantId: invoice.tenantId,
          branchId: till.branchId,
          invoiceId: invoice.id,
          kind: 'PAYMENT',
          paymentMethodId: method.id,
          methodType: method.type,
          methodName: method.name,
          amount,
          tenderedAmount: tendered,
          changeAmount: tendered ? tendered.minus(amount) : null,
          reference: input.reference ?? null,
          giftVoucherId: voucher?.id ?? null,
          bookingDepositId: method.type === 'ONLINE_DEPOSIT' ? input.bookingDepositId! : null,
          cashDrawerSessionId: method.type === 'CASH' ? cashSession : null,
          businessDate: dateColumn(businessDate),
          receivedById: principal.userId,
          receivedByName: principal.fullName,
        },
      });
      if (voucher) {
        await this.vouchers.redeem(tx, voucher, amount, {
          invoiceId: invoice.id,
          paymentId: payment.id,
        });
      }
      if (method.type === 'LOYALTY_POINTS') {
        await this.ports.loyalty().redeem(tx, {
          customerId: invoice.customerId,
          amount: amount.toFixed(2),
          paymentId: payment.id,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          branchId: till.branchId,
          businessDate,
        });
      }
    }

    const paid = total.equals(due);
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        amountPaid: invoice.amountPaid.plus(total),
        ...(paid ? { status: 'PAID', paidAt: new Date() } : {}),
      },
    });
    if (paid) await this.vouchers.activateForInvoice(tx, invoice.id);
    return paid;
  }

  /** Pays out a credit note. The amounts must add up to its total. */
  async refund(
    tx: Tx,
    invoice: Invoice,
    creditNoteId: string,
    inputs: readonly RefundPaymentDto[],
    till: Till,
  ): Promise<void> {
    const methods = await this.methods(tx, inputs);
    if (
      [...methods.values()].some((m) =>
        ['GIFT_VOUCHER', 'LOYALTY_POINTS', 'ONLINE_DEPOSIT'].includes(m.type),
      )
    ) {
      throw businessRule(
        'REFUND_METHOD_NOT_ALLOWED',
        'Refunds go back in cash, by card or by transfer, not onto a gift voucher, as points or as a deposit',
      );
    }
    const cashSession = [...methods.values()].some((m) => m.type === 'CASH')
      ? await this.drawer.requireOpen(tx, till.branchId)
      : null;
    const businessDate = dateColumn(localDate(new Date(), till.timeZone));
    const principal = RequestContext.requirePrincipal();
    for (const input of inputs) {
      const method = methods.get(input.methodId)!;
      await tx.payment.create({
        data: {
          tenantId: invoice.tenantId,
          branchId: till.branchId,
          invoiceId: invoice.id,
          kind: 'REFUND',
          creditNoteId,
          paymentMethodId: method.id,
          methodType: method.type,
          methodName: method.name,
          amount: input.amount,
          reference: input.reference ?? null,
          cashDrawerSessionId: method.type === 'CASH' ? cashSession : null,
          businessDate,
          receivedById: principal.userId,
          receivedByName: principal.fullName,
        },
      });
    }
  }

  /**
   * Reverses every payment of an invoice being voided: same method, same
   * amount; cash comes out of the open drawer, voucher balances are restored.
   * Returns the total paid back.
   */
  async reverseAll(tx: Tx, invoice: Invoice, till: Till): Promise<Prisma.Decimal> {
    const payments = await tx.payment.findMany({
      where: { tenantId: invoice.tenantId, invoiceId: invoice.id, kind: 'PAYMENT' },
      include: { reversedBy: { select: { id: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const open = payments.filter((p) => !p.reversedBy.length);
    if (!open.length) return new Prisma.Decimal(0);
    const cashSession = open.some((p) => p.methodType === 'CASH')
      ? await this.drawer.requireOpen(tx, till.branchId)
      : null;
    const businessDate = dateColumn(localDate(new Date(), till.timeZone));
    const principal = RequestContext.requirePrincipal();
    let total = new Prisma.Decimal(0);
    for (const payment of open) {
      const reversal = await tx.payment.create({
        data: {
          tenantId: invoice.tenantId,
          branchId: till.branchId,
          invoiceId: invoice.id,
          kind: 'REFUND',
          reversesPaymentId: payment.id,
          paymentMethodId: payment.paymentMethodId,
          methodType: payment.methodType,
          methodName: payment.methodName,
          amount: payment.amount,
          reference: payment.reference,
          giftVoucherId: payment.giftVoucherId,
          // A voided deposit payment gives the deposit back: the ledger nets it out.
          bookingDepositId: payment.bookingDepositId,
          cashDrawerSessionId: payment.methodType === 'CASH' ? cashSession : null,
          businessDate,
          receivedById: principal.userId,
          receivedByName: principal.fullName,
        },
      });
      if (payment.giftVoucherId) {
        await this.vouchers.restore(tx, payment.giftVoucherId, payment.amount, {
          invoiceId: invoice.id,
          paymentId: reversal.id,
        });
      }
      if (payment.methodType === 'LOYALTY_POINTS') {
        await this.ports.loyalty().restore(tx, {
          paymentId: payment.id,
          reversalPaymentId: reversal.id,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          branchId: till.branchId,
          businessDate: localDate(new Date(), till.timeZone),
        });
      }
      total = total.plus(payment.amount);
    }
    return total;
  }

  /** Active methods for the inputs; 422 UNKNOWN_PAYMENT_METHOD for any other. */
  private async methods(
    tx: Tx,
    inputs: readonly { methodId: string }[],
  ): Promise<Map<string, PaymentMethod>> {
    if (!inputs.length) return new Map();
    const methods = await this.settings.activeMethods(
      tx,
      inputs.map((p) => p.methodId),
    );
    if (inputs.some((p) => !methods.has(p.methodId))) {
      throw businessRule('UNKNOWN_PAYMENT_METHOD', 'This payment method is not available');
    }
    return methods;
  }
}
