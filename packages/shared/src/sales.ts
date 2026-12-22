/**
 * Response contracts of the Phase 3 API (sales and revenue), shared with the
 * web app. Same rules as operations.ts: timestamps are ISO 8601 UTC strings,
 * local (business) dates are `YYYY-MM-DD`, money and rates are decimal strings.
 */
import type { CustomerSummary } from './operations.js';
import type { Discount, InvoiceItemType, TaxSummary } from './pricing.js';

// -----------------------------------------------------------------------------
// Configuration: taxes and payment methods
// -----------------------------------------------------------------------------

export interface TaxRate {
  id: string;
  /** Printed on invoices, e.g. "VAT". */
  name: string;
  /** Percentage, e.g. "18.0000". */
  rate: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** What a payment method does; tenants name their own methods of each type. */
export const PAYMENT_METHOD_TYPES = [
  'CASH',
  'CARD',
  'BANK_TRANSFER',
  'QR',
  'GIFT_VOUCHER',
  'OTHER',
  'LOYALTY_POINTS',
  /** A deposit the client paid online when booking (Phase 9); the method is created by online booking. */
  'ONLINE_DEPOSIT',
] as const;
export type PaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];

/**
 * Types a business can add methods of. LOYALTY_POINTS (Phase 5) is managed by
 * the loyalty programme: its method is created when the programme is enabled.
 * ONLINE_DEPOSIT (Phase 9) likewise, when online booking takes deposits.
 */
export const MANUAL_PAYMENT_METHOD_TYPES = [
  'CASH',
  'CARD',
  'BANK_TRANSFER',
  'QR',
  'GIFT_VOUCHER',
  'OTHER',
] as const satisfies readonly PaymentMethodType[];

export interface PaymentMethod {
  id: string;
  name: string;
  type: PaymentMethodType;
  isActive: boolean;
  sortOrder: number;
}

/** GET /sales/checkout-settings: everything the point of sale needs to price a cart. */
export interface CheckoutSettings {
  branchId: string;
  currencyCode: string;
  pricesIncludeTax: boolean;
  /** Percentage, or null for no service charge (the branch's own rate wins). */
  serviceChargeRate: string | null;
  /** Active taxes, applied in this order. */
  taxes: TaxRate[];
  /** Active payment methods. */
  paymentMethods: PaymentMethod[];
}

// -----------------------------------------------------------------------------
// Invoices
// -----------------------------------------------------------------------------

/** ISSUED: money still due. PAID: settled (refunds don't reopen it). VOID: cancelled. */
export const INVOICE_STATUSES = ['ISSUED', 'PAID', 'VOID'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export interface InvoiceItemTax {
  name: string;
  rate: string;
  taxableAmount: string;
  amount: string;
}

export interface InvoiceItem {
  id: string;
  type: InvoiceItemType;
  serviceId: string | null;
  /** The retail product sold (PRODUCT lines, Phase 6). */
  productId: string | null;
  appointmentLineId: string | null;
  employeeId: string | null;
  employeeName: string | null;
  /** Frozen name of the service, voucher or custom item. */
  description: string;
  quantity: string;
  unitPrice: string;
  /** The line discount as given; the invoice discount share is in discountAmount. */
  discount: Discount | null;
  discountAmount: string;
  /** The client's membership discount on this line (part of discountAmount). */
  memberDiscountAmount: string;
  netAmount: string;
  serviceChargeAmount: string;
  taxAmount: string;
  lineTotal: string;
  taxes: InvoiceItemTax[];
  /** The voucher this line sold. */
  giftVoucher: { id: string; code: string } | null;
  /** The client package this line sold (PACKAGE lines). */
  soldPackage: { id: string; name: string } | null;
  /** The membership this line sold (MEMBERSHIP lines). */
  soldMembership: { id: string; planName: string } | null;
  /** The package whose session paid for this service (a price-0 SERVICE line). */
  packageRedemption: { customerPackageId: string; packageName: string } | null;
  /** Credited so far by refunds. */
  refundedAmount: string;
  /** Put back on the shelf so far by refunds (PRODUCT lines; "0" otherwise). */
  restockedQuantity: string;
}

export interface InvoiceTip {
  employeeId: string;
  employeeName: string;
  amount: string;
}

export const PAYMENT_KINDS = ['PAYMENT', 'REFUND'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export interface Payment {
  id: string;
  kind: PaymentKind;
  methodId: string;
  methodName: string;
  methodType: PaymentMethodType;
  amount: string;
  /** Cash handed over (cash payments), and the change given back. */
  tenderedAmount: string | null;
  changeAmount: string | null;
  /** Card approval code, transfer reference... */
  reference: string | null;
  giftVoucherCode: string | null;
  /** Loyalty point payments: the points taken (or given back, on a reversal). */
  loyaltyPoints: number | null;
  /** Online deposit payments (Phase 9): the deposit used (or given back, on a reversal). */
  bookingDepositId: string | null;
  /** Refunds: the credit note they pay out (null for reversals of a voided invoice). */
  creditNoteId: string | null;
  businessDate: string;
  receivedBy: { userId: string | null; name: string | null };
  createdAt: string;
}

export interface CreditNoteItem {
  invoiceItemId: string;
  description: string;
  amount: string;
  /** Units put back in stock with this refund (PRODUCT lines), or null. */
  restockQuantity: string | null;
}

export interface CreditNote {
  id: string;
  number: string;
  reason: string;
  netTotal: string;
  serviceChargeTotal: string;
  taxTotal: string;
  total: string;
  businessDate: string;
  items: CreditNoteItem[];
  issuedBy: { userId: string | null; name: string | null };
  issuedAt: string;
}

export interface InvoiceSummary {
  id: string;
  number: string;
  branchId: string;
  status: InvoiceStatus;
  customer: CustomerSummary | null;
  guestName: string | null;
  appointmentId: string | null;
  /** Local date at the branch when it was issued. */
  businessDate: string;
  issuedAt: string;
  /** Invoice total (excludes tips). */
  total: string;
  tipTotal: string;
  amountPaid: string;
  /** Paid back: refunds and reversals. */
  amountRefunded: string;
  /** Credit notes issued against it. */
  creditedTotal: string;
  /** total + tips − paid; 0 when void. */
  balanceDue: string;
}

export interface Invoice extends InvoiceSummary {
  currencyCode: string;
  pricesIncludeTax: boolean;
  serviceChargeRate: string | null;
  subtotal: string;
  discountTotal: string;
  invoiceDiscount: Discount | null;
  discountReason: string | null;
  netTotal: string;
  serviceChargeTotal: string;
  taxTotal: string;
  taxSummary: Omit<TaxSummary, 'taxId'>[];
  notes: string | null;
  items: InvoiceItem[];
  tips: InvoiceTip[];
  payments: Payment[];
  creditNotes: CreditNote[];
  issuedBy: { userId: string | null; name: string | null };
  paidAt: string | null;
  voidedAt: string | null;
  voidedBy: { userId: string | null; name: string | null } | null;
  voidReason: string | null;
  /** The membership whose discount was applied, frozen as it was then. */
  membership: { id: string; planName: string; discountRate: string } | null;
  /** Loyalty points this invoice earned, net of reversals. */
  loyaltyPointsEarned: number;
}

/** GET /sales/invoices/:id/receipt: the invoice plus what is printed around it. */
export interface Receipt {
  invoice: Invoice;
  business: {
    name: string;
    legalName: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    address: string[];
    registrationNumber: string | null;
    taxRegistrationNumber: string | null;
    footer: string | null;
    brandColor: string | null;
  };
  branch: { name: string; code: string; phone: string | null; address: string[] };
  timezone: string;
}

/** An appointment waiting at the till: checked in, in service or done, not yet billed. */
export interface CheckoutQueueEntry {
  appointmentId: string;
  status: 'CHECKED_IN' | 'IN_SERVICE' | 'COMPLETED';
  startsAt: string;
  customer: CustomerSummary | null;
  guestName: string | null;
  /** Booked services, with who did them and the quoted price. */
  lines: {
    appointmentLineId: string;
    serviceId: string;
    serviceName: string;
    employeeId: string;
    employeeName: string;
    price: string;
  }[];
  total: string;
}

// -----------------------------------------------------------------------------
// Gift vouchers (G-3)
// -----------------------------------------------------------------------------

/** PENDING until the invoice that sold it is paid; VOID when that invoice is voided. */
export const GIFT_VOUCHER_STATUSES = ['PENDING', 'ACTIVE', 'VOID'] as const;
export type GiftVoucherStatus = (typeof GIFT_VOUCHER_STATUSES)[number];

export const GIFT_VOUCHER_TRANSACTION_TYPES = ['ISSUE', 'REDEEM', 'RESTORE', 'VOID'] as const;
export type GiftVoucherTransactionType = (typeof GIFT_VOUCHER_TRANSACTION_TYPES)[number];

export interface GiftVoucher {
  id: string;
  /** 12 characters, printed in groups of four. */
  code: string;
  branchId: string;
  status: GiftVoucherStatus;
  initialAmount: string;
  balance: string;
  /** Last day it can be used (local date), or null for no expiry. */
  expiresOn: string | null;
  customer: CustomerSummary | null;
  recipientName: string | null;
  soldInvoice: { id: string; number: string } | null;
  createdAt: string;
}

export interface GiftVoucherTransaction {
  id: string;
  type: GiftVoucherTransactionType;
  amount: string;
  balanceAfter: string;
  invoice: { id: string; number: string } | null;
  actorName: string | null;
  createdAt: string;
}

export interface GiftVoucherDetail extends GiftVoucher {
  transactions: GiftVoucherTransaction[];
}

// -----------------------------------------------------------------------------
// Cash drawer (G-4)
// -----------------------------------------------------------------------------

export const CASH_DRAWER_STATUSES = ['OPEN', 'CLOSED'] as const;
export type CashDrawerStatus = (typeof CASH_DRAWER_STATUSES)[number];

export const CASH_MOVEMENT_TYPES = ['PAY_IN', 'PAY_OUT'] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

export interface CashMovement {
  id: string;
  type: CashMovementType;
  amount: string;
  reason: string;
  createdBy: string | null;
  createdAt: string;
}

export interface CashDrawerSession {
  id: string;
  branchId: string;
  status: CashDrawerStatus;
  /** Local date the drawer was opened. */
  businessDate: string;
  openedAt: string;
  openedBy: string | null;
  openingFloat: string;
  cashReceived: string;
  cashRefunded: string;
  payIns: string;
  payOuts: string;
  /** Float + received − refunded + pay-ins − pay-outs. Frozen when closed. */
  expectedCash: string;
  countedCash: string | null;
  /** Counted − expected (negative: short). */
  difference: string | null;
  closedAt: string | null;
  closedBy: string | null;
  closeNote: string | null;
  movements: CashMovement[];
}

// -----------------------------------------------------------------------------
// Reports
// -----------------------------------------------------------------------------

export interface SalesFigures {
  /** Invoices issued (not voided). */
  invoiceCount: number;
  voidCount: number;
  /** Revenue lines (services and custom items) before discounts. */
  grossSales: string;
  discounts: string;
  netSales: string;
  serviceCharge: string;
  tax: string;
  /** Gift vouchers sold: a liability, not revenue. */
  giftVouchersSold: string;
  /** Σ invoice totals = net sales + service charge + tax + vouchers sold. */
  invoiced: string;
  /** Credit notes issued (incl. tax). */
  refunds: string;
  tips: string;
  /** Money received minus money paid back, any method. */
  collected: string;
}

export interface DailySalesRow extends SalesFigures {
  date: string;
}

export interface PaymentMixRow {
  methodName: string;
  methodType: PaymentMethodType;
  received: string;
  refunded: string;
  net: string;
}

export interface ServiceSalesRow {
  serviceId: string | null;
  name: string;
  quantity: string;
  netSales: string;
}

export interface StaffSalesRow {
  employeeId: string;
  name: string;
  /** Service lines performed. */
  services: number;
  netSales: string;
  tips: string;
}

/** GET /reports/daily-sales. Figures are by business date at each branch. */
export interface DailySalesReport {
  /** Null: every branch the user can access. */
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  days: DailySalesRow[];
  totals: SalesFigures;
  paymentMix: PaymentMixRow[];
  services: ServiceSalesRow[];
  staff: StaffSalesRow[];
}
