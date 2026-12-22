import type { Discount } from '@salon/shared';
import { fromDateColumn } from '../../common/validation/operations.validators.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { InvoiceResponseDto, InvoiceSummaryResponseDto } from './dto/sales.dto.js';

const CUSTOMER = { select: { id: true, fullName: true, phone: true, email: true } } as const;

export const INVOICE_SUMMARY_INCLUDE = {
  customer: CUSTOMER,
} as const satisfies Prisma.InvoiceInclude;

export const INVOICE_INCLUDE = {
  customer: CUSTOMER,
  items: {
    include: {
      employee: { select: { fullName: true } },
      taxes: { orderBy: { createdAt: 'asc' } },
      giftVoucher: { select: { id: true, code: true } },
      creditNoteItems: { select: { amount: true, restockQuantity: true } },
      customerPackage: { select: { id: true, name: true } },
      customerMembership: { select: { id: true, planName: true } },
      packageUsages: {
        where: { type: 'REDEEM' },
        select: { customerPackage: { select: { id: true, name: true } } },
        take: 1,
      },
    },
    orderBy: { sortOrder: 'asc' },
  },
  tips: { include: { employee: { select: { fullName: true } } } },
  payments: {
    include: {
      giftVoucher: { select: { code: true } },
      loyaltyEntries: { select: { points: true } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  creditNotes: {
    include: { items: { include: { invoiceItem: { select: { description: true } } } } },
    orderBy: { sequenceNumber: 'asc' },
  },
  membership: { select: { id: true, planName: true, discountRate: true } },
  // Points earned and taken back by refunds or a void (not points payments).
  loyalty: { where: { paymentId: null }, select: { points: true } },
} as const satisfies Prisma.InvoiceInclude;

export type InvoiceSummaryRow = Prisma.InvoiceGetPayload<{
  include: typeof INVOICE_SUMMARY_INCLUDE;
}>;
export type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof INVOICE_INCLUDE }>;

const money = (value: Prisma.Decimal): string => value.toFixed(2);
/** Up to 3 decimals, without trailing zeros ("2", "0.5"). */
const quantity = (value: Prisma.Decimal): string => value.toFixed(3).replace(/\.?0+$/, '');

function discountOf(type: Discount['type'] | null, value: Prisma.Decimal | null): Discount | null {
  if (!type || !value) return null;
  // Percentages keep up to 4 decimals, amounts 2; drop trailing zeros ("10", "12.5").
  return { type, value: value.toFixed(type === 'PERCENT' ? 4 : 2).replace(/\.?0+$/, '') };
}

/** What is still to pay: total + tips − paid (nothing on a void invoice). */
export function balanceDue(row: {
  status: string;
  total: Prisma.Decimal;
  tipTotal: Prisma.Decimal;
  amountPaid: Prisma.Decimal;
}): Prisma.Decimal {
  if (row.status === 'VOID') return new Prisma.Decimal(0);
  return row.total.plus(row.tipTotal).minus(row.amountPaid);
}

export function toInvoiceSummaryDto(row: InvoiceSummaryRow): InvoiceSummaryResponseDto {
  return {
    id: row.id,
    number: row.number,
    branchId: row.branchId,
    status: row.status,
    customer: row.customer,
    guestName: row.guestName,
    appointmentId: row.appointmentId,
    businessDate: fromDateColumn(row.businessDate),
    issuedAt: row.issuedAt.toISOString(),
    total: money(row.total),
    tipTotal: money(row.tipTotal),
    amountPaid: money(row.amountPaid),
    amountRefunded: money(row.amountRefunded),
    creditedTotal: money(row.creditedTotal),
    balanceDue: money(balanceDue(row)),
  };
}

export function toInvoiceDto(row: InvoiceRow): InvoiceResponseDto {
  // Tax summary by (name, rate), in the order taxes first appear.
  const summary = new Map<
    string,
    { name: string; rate: string; taxable: Prisma.Decimal; amount: Prisma.Decimal }
  >();
  for (const item of row.items) {
    for (const tax of item.taxes) {
      const key = `${tax.name}|${tax.rate.toFixed(4)}`;
      const entry = summary.get(key) ?? {
        name: tax.name,
        rate: tax.rate.toFixed(4),
        taxable: new Prisma.Decimal(0),
        amount: new Prisma.Decimal(0),
      };
      entry.taxable = entry.taxable.plus(tax.taxableAmount);
      entry.amount = entry.amount.plus(tax.amount);
      summary.set(key, entry);
    }
  }

  return {
    ...toInvoiceSummaryDto(row),
    currencyCode: row.currencyCode,
    pricesIncludeTax: row.pricesIncludeTax,
    serviceChargeRate: row.serviceChargeRate?.toFixed(4) ?? null,
    subtotal: money(row.subtotal),
    discountTotal: money(row.discountTotal),
    invoiceDiscount: discountOf(row.discountType, row.discountValue),
    discountReason: row.discountReason,
    netTotal: money(row.netTotal),
    serviceChargeTotal: money(row.serviceChargeTotal),
    taxTotal: money(row.taxTotal),
    taxSummary: [...summary.values()].map((t) => ({
      name: t.name,
      rate: t.rate,
      taxableAmount: money(t.taxable),
      amount: money(t.amount),
    })),
    notes: row.notes,
    items: row.items.map((item) => ({
      id: item.id,
      type: item.type,
      serviceId: item.serviceId,
      productId: item.productId,
      appointmentLineId: item.appointmentLineId,
      employeeId: item.employeeId,
      employeeName: item.employee?.fullName ?? null,
      description: item.description,
      quantity: quantity(item.quantity),
      unitPrice: money(item.unitPrice),
      discount: discountOf(item.discountType, item.discountValue),
      discountAmount: money(item.discountAmount),
      memberDiscountAmount: money(item.memberDiscountAmount),
      netAmount: money(item.netAmount),
      serviceChargeAmount: money(item.serviceChargeAmount),
      taxAmount: money(item.taxAmount),
      lineTotal: money(item.lineTotal),
      taxes: item.taxes.map((t) => ({
        name: t.name,
        rate: t.rate.toFixed(4),
        taxableAmount: money(t.taxableAmount),
        amount: money(t.amount),
      })),
      giftVoucher: item.giftVoucher,
      soldPackage: item.customerPackage,
      soldMembership: item.customerMembership,
      packageRedemption: item.packageUsages[0]
        ? {
            customerPackageId: item.packageUsages[0].customerPackage.id,
            packageName: item.packageUsages[0].customerPackage.name,
          }
        : null,
      refundedAmount: money(
        item.creditNoteItems.reduce((sum, c) => sum.plus(c.amount), new Prisma.Decimal(0)),
      ),
      restockedQuantity: quantity(
        item.creditNoteItems.reduce(
          (sum, c) => sum.plus(c.restockQuantity ?? 0),
          new Prisma.Decimal(0),
        ),
      ),
    })),
    tips: row.tips.map((tip) => ({
      employeeId: tip.employeeId,
      employeeName: tip.employee.fullName,
      amount: money(tip.amount),
    })),
    payments: row.payments.map((p) => ({
      id: p.id,
      kind: p.kind,
      methodId: p.paymentMethodId,
      methodName: p.methodName,
      methodType: p.methodType,
      amount: money(p.amount),
      tenderedAmount: p.tenderedAmount ? money(p.tenderedAmount) : null,
      changeAmount: p.changeAmount ? money(p.changeAmount) : null,
      reference: p.reference,
      giftVoucherCode: p.giftVoucher?.code ?? null,
      loyaltyPoints: p.loyaltyEntries[0] ? Math.abs(p.loyaltyEntries[0].points) : null,
      bookingDepositId: p.bookingDepositId,
      creditNoteId: p.creditNoteId,
      businessDate: fromDateColumn(p.businessDate),
      receivedBy: { userId: p.receivedById, name: p.receivedByName },
      createdAt: p.createdAt.toISOString(),
    })),
    creditNotes: row.creditNotes.map((note) => ({
      id: note.id,
      number: note.number,
      reason: note.reason,
      netTotal: money(note.netTotal),
      serviceChargeTotal: money(note.serviceChargeTotal),
      taxTotal: money(note.taxTotal),
      total: money(note.total),
      businessDate: fromDateColumn(note.businessDate),
      items: note.items.map((i) => ({
        invoiceItemId: i.invoiceItemId,
        description: i.invoiceItem.description,
        amount: money(i.amount),
        restockQuantity: i.restockQuantity ? quantity(i.restockQuantity) : null,
      })),
      issuedBy: { userId: note.issuedById, name: note.issuedByName },
      issuedAt: note.issuedAt.toISOString(),
    })),
    issuedBy: { userId: row.issuedById, name: row.issuedByName },
    paidAt: row.paidAt?.toISOString() ?? null,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidedBy: row.voidedAt ? { userId: row.voidedById, name: row.voidedByName } : null,
    voidReason: row.voidReason,
    membership: row.membership
      ? {
          id: row.membership.id,
          planName: row.membership.planName,
          discountRate: row.membership.discountRate.toFixed(4),
        }
      : null,
    loyaltyPointsEarned: row.loyalty.reduce((sum, entry) => sum + entry.points, 0),
  };
}
