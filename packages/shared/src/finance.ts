/**
 * Phase 7 — finance and analytics: expenses, the report contracts, the
 * dashboard summary and the exports. Reports read the ledgers of Phases 3–6
 * live (ADR-020), so the arithmetic that turns their sums into statements
 * lives here, where both apps and the tests can check it.
 */
import { compareMoney, fromCents, subtractMoney, sumMoney, toCents } from './pricing.js';
import type { InvoiceItemType } from './pricing.js';
import type { PaymentMixRow, SalesFigures, StaffSalesRow } from './sales.js';
import { addDays, daysBetween } from './time.js';

// -----------------------------------------------------------------------------
// Expenses (BR-F1)
// -----------------------------------------------------------------------------

/** How an expense was paid. Informational: expenses don't move the cash drawer. */
export const EXPENSE_PAYMENT_METHODS = [
  'CASH',
  'CARD',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER',
] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

export const EXPENSE_PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank transfer',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
};

/** ACTIVE counts in reports; VOID was recorded by mistake and is kept for the audit trail. */
export const EXPENSE_STATUSES = ['ACTIVE', 'VOID'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/** Categories a business starts with (created the first time categories are read). */
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity and water',
  'Telephone and internet',
  'Repairs and maintenance',
  'Cleaning and laundry',
  'Marketing',
  'Transport',
  'Bank charges',
  'Other',
] as const;

export interface ExpenseCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Receipt files: photos or PDFs, checked by their content, not their name. */
export const ATTACHMENT_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export type AttachmentContentType = (typeof ATTACHMENT_CONTENT_TYPES)[number];
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_EXPENSE = 5;

export interface ExpenseAttachment {
  id: string;
  fileName: string;
  contentType: AttachmentContentType;
  sizeBytes: number;
  uploadedByName: string | null;
  createdAt: string;
}

/** A short-lived link to open a stored file (GET /expenses/:id/attachments/:id/link). */
export interface FileLink {
  url: string;
  expiresAt: string;
}

export interface Expense {
  id: string;
  branch: { id: string; name: string };
  category: { id: string; name: string };
  /** Local date the cost belongs to (YYYY-MM-DD). */
  expenseDate: string;
  description: string;
  amount: string;
  paymentMethod: ExpensePaymentMethod;
  /** Who was paid (landlord, utility, shop). */
  payee: string | null;
  /** Their bill or receipt number. */
  reference: string | null;
  notes: string | null;
  status: ExpenseStatus;
  attachments: ExpenseAttachment[];
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  voidedAt: string | null;
  voidedByName: string | null;
  voidReason: string | null;
}

/** GET /expenses/totals: what the current filter adds up to (active expenses only). */
export interface ExpenseTotals {
  count: number;
  amount: string;
}

// -----------------------------------------------------------------------------
// Report periods
// -----------------------------------------------------------------------------

/** Longest range of the period reports (sales, P&L, staff costs, expenses), in days. */
export const MAX_PERIOD_REPORT_DAYS = 366;
/** Ranges up to this many days are broken down by day, longer ones by month. */
export const DAILY_BREAKDOWN_MAX_DAYS = 62;

export type ReportInterval = 'day' | 'month';

export interface ReportPeriod {
  /** "2026-12-21" (day) or "2026-12" (month). */
  key: string;
  /** First and last dates of the period inside the report's range. */
  from: string;
  to: string;
}

/** Days for short ranges, months for long ones. */
export const reportInterval = (from: string, to: string): ReportInterval =>
  daysBetween(from, to) + 1 <= DAILY_BREAKDOWN_MAX_DAYS ? 'day' : 'month';

/** The period a date falls in. */
export const periodKey = (date: string, interval: ReportInterval): string =>
  interval === 'day' ? date : date.slice(0, 7);

/** Every period from `from` to `to`, clipped to the range, in order. */
export function reportPeriods(from: string, to: string, interval: ReportInterval): ReportPeriod[] {
  const periods: ReportPeriod[] = [];
  let start = from;
  while (start <= to) {
    let end: string;
    if (interval === 'day') {
      end = start;
    } else {
      const [y, m] = start.split('-').map(Number) as [number, number];
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      end = `${start.slice(0, 7)}-${String(last).padStart(2, '0')}`;
      if (end > to) end = to;
    }
    periods.push({ key: periodKey(start, interval), from: start, to: end });
    start = addDays(end, 1);
  }
  return periods;
}

// -----------------------------------------------------------------------------
// Sales report (BR-F2: sales by service, staff and branch; payment methods)
// -----------------------------------------------------------------------------

/** A service, product, package, membership or custom item and what it sold. */
export interface ItemSalesRow {
  type: InvoiceItemType;
  /** The service, product, package or plan; null for custom items. */
  itemId: string | null;
  name: string;
  quantity: string;
  netSales: string;
}

export interface BranchSalesRow extends SalesFigures {
  branchId: string;
  name: string;
}

export interface PeriodSalesRow extends SalesFigures {
  period: string;
}

/** GET /reports/sales: up to a year, by day or month, branch, item, staff and payment method. */
export interface SalesReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  interval: ReportInterval;
  totals: SalesFigures;
  trend: PeriodSalesRow[];
  branches: BranchSalesRow[];
  items: ItemSalesRow[];
  staff: StaffSalesRow[];
  paymentMix: PaymentMixRow[];
}

// -----------------------------------------------------------------------------
// Profit and loss
// -----------------------------------------------------------------------------

/**
 * The sums a profit and loss statement is built from. All are positive for
 * the usual case; costs and refunds are subtracted by `profitAndLoss()`.
 */
export interface ProfitAndLossInputs {
  /** Net sales of invoices issued (not voided), gift vouchers left out: they are a liability. */
  netSales: string;
  /** Net amount of credit notes issued (gift voucher lines left out). */
  refunds: string;
  /** Service charge invoiced, less what credit notes gave back. */
  serviceCharge: string;
  /** Cost of retail products sold, less the cost of those that came back. */
  productCost: string;
  /** Cost of products used up by services (recipes), less what voids gave back. */
  consumablesCost: string;
  /** Commissions earned and commission adjustments (tips are not the business's cost). */
  commissions: string;
  /** Pay from approved and locked payroll runs, commissions and tips left out (counted above or not a cost). */
  salaries: string;
  /** EPF / ETF and other employer contributions of those runs. */
  employerContributions: string;
  /** Active expenses. */
  expenses: string;
  /** Stock written off or found by adjustments, at cost (negative: more found than lost). */
  stockLosses: string;
}

export interface ProfitAndLossFigures extends ProfitAndLossInputs {
  /** Net sales − refunds + service charge. */
  revenue: string;
  /** Product cost + consumables + commissions. */
  costOfSales: string;
  grossProfit: string;
  /** Salaries + employer contributions + expenses + stock losses. */
  operatingExpenses: string;
  netProfit: string;
}

export const PROFIT_AND_LOSS_INPUTS = [
  'netSales',
  'refunds',
  'serviceCharge',
  'productCost',
  'consumablesCost',
  'commissions',
  'salaries',
  'employerContributions',
  'expenses',
  'stockLosses',
] as const satisfies readonly (keyof ProfitAndLossInputs)[];

export const ZERO_PROFIT_AND_LOSS_INPUTS: ProfitAndLossInputs = Object.freeze({
  netSales: '0.00',
  refunds: '0.00',
  serviceCharge: '0.00',
  productCost: '0.00',
  consumablesCost: '0.00',
  commissions: '0.00',
  salaries: '0.00',
  employerContributions: '0.00',
  expenses: '0.00',
  stockLosses: '0.00',
});

/** The statement's subtotals from its inputs, exactly (in cents). */
export function profitAndLoss(inputs: ProfitAndLossInputs): ProfitAndLossFigures {
  const revenue = subtractMoney(sumMoney([inputs.netSales, inputs.serviceCharge]), inputs.refunds);
  const costOfSales = sumMoney([inputs.productCost, inputs.consumablesCost, inputs.commissions]);
  const grossProfit = subtractMoney(revenue, costOfSales);
  const operatingExpenses = sumMoney([
    inputs.salaries,
    inputs.employerContributions,
    inputs.expenses,
    inputs.stockLosses,
  ]);
  return {
    ...normaliseInputs(inputs),
    revenue,
    costOfSales,
    grossProfit,
    operatingExpenses,
    netProfit: subtractMoney(grossProfit, operatingExpenses),
  };
}

/** Line-by-line sum of several statements' inputs (periods → total). */
export function sumProfitAndLossInputs(
  statements: readonly ProfitAndLossInputs[],
): ProfitAndLossInputs {
  const total = { ...ZERO_PROFIT_AND_LOSS_INPUTS };
  for (const key of PROFIT_AND_LOSS_INPUTS) {
    total[key] = sumMoney(statements.map((s) => s[key]));
  }
  return total;
}

function normaliseInputs(inputs: ProfitAndLossInputs): ProfitAndLossInputs {
  const out = { ...ZERO_PROFIT_AND_LOSS_INPUTS };
  for (const key of PROFIT_AND_LOSS_INPUTS) out[key] = sumMoney([inputs[key]]);
  return out;
}

/** `part` as a percentage of `whole`, one decimal ("23.5"); null when `whole` is not positive. */
export function percentOf(part: string, whole: string): string | null {
  const w = toCents(whole);
  if (w <= 0n) return null;
  // Tenths of a percent, rounded half away from zero.
  const scaled = toCents(part) * 1000n;
  const q = scaled / w;
  const r = scaled % w;
  const rounded = 2n * (r < 0n ? -r : r) >= w ? q + (scaled < 0n ? -1n : 1n) : q;
  const sign = rounded < 0n ? '-' : '';
  const abs = rounded < 0n ? -rounded : rounded;
  return `${sign}${abs / 10n}.${abs % 10n}`;
}

export interface ProfitAndLossPeriod extends ProfitAndLossFigures {
  period: string;
  from: string;
  to: string;
}

export interface CategoryAmount {
  categoryId: string;
  name: string;
  count: number;
  amount: string;
}

/** GET /reports/profit-and-loss: by month (or day for short ranges), with the total. */
export interface ProfitAndLossReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  interval: ReportInterval;
  periods: ProfitAndLossPeriod[];
  total: ProfitAndLossFigures;
  expensesByCategory: CategoryAmount[];
  /** Money that passed through but is not income or cost. */
  memo: {
    taxCollected: string;
    tipsCollected: string;
    giftVouchersSold: string;
    /** Money in minus money paid back. */
    collected: string;
  };
  /** Payroll runs in the range still in draft: not counted until approved. */
  draftPayrollRuns: number;
  /** Stock movements without a unit cost, counted at zero. */
  uncostedMovements: number;
}

// -----------------------------------------------------------------------------
// Staff costs (commissions and payroll)
// -----------------------------------------------------------------------------

export interface StaffCostFigures {
  /** Net sales of the lines they performed (for cost-to-sales). */
  netSales: string;
  /** Commissions earned net of reversals. */
  commissions: string;
  /** Hand-made commission corrections. */
  adjustments: string;
  /** Tips received for them (passed on, not the business's cost). */
  tips: string;
  /** Payroll pay without commissions and tips (basic, allowances, other earnings). */
  salaries: string;
  employerContributions: string;
  /** Commissions + adjustments + salaries + employer contributions. */
  totalCost: string;
}

export interface StaffCostRow extends StaffCostFigures {
  employeeId: string;
  name: string;
}

export interface PayrollRunRef {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'DRAFT' | 'APPROVED' | 'LOCKED';
}

/** GET /reports/staff-costs. Payroll counts runs ending in the range, once approved. */
export interface StaffCostReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  rows: StaffCostRow[];
  totals: StaffCostFigures;
  payrollRuns: PayrollRunRef[];
}

export function staffTotalCost(
  f: Pick<StaffCostFigures, 'commissions' | 'adjustments' | 'salaries' | 'employerContributions'>,
): string {
  return sumMoney([f.commissions, f.adjustments, f.salaries, f.employerContributions]);
}

// -----------------------------------------------------------------------------
// Stock valuation
// -----------------------------------------------------------------------------

export interface StockValuationRow {
  productId: string;
  name: string;
  sku: string | null;
  category: string | null;
  unit: string;
  /** Σ movements up to and including `asOf`. */
  quantity: string;
  /** The product's current cost (latest receipt); null when never costed. */
  unitCost: string | null;
  value: string;
}

/** GET /reports/stock-valuation: quantity on a date × the latest cost. */
export interface StockValuationReport {
  branchId: string | null;
  asOf: string;
  currencyCode: string;
  rows: StockValuationRow[];
  categories: { name: string | null; value: string }[];
  branches: { branchId: string; name: string; value: string }[];
  totalValue: string;
  /** Products held without a cost (valued at zero). */
  uncostedProducts: number;
}

// -----------------------------------------------------------------------------
// Expenses report
// -----------------------------------------------------------------------------

export interface ExpenseReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  interval: ReportInterval;
  count: number;
  total: string;
  categories: CategoryAmount[];
  branches: { branchId: string; name: string; count: number; amount: string }[];
  trend: { period: string; amount: string }[];
  paymentMethods: { paymentMethod: ExpensePaymentMethod; count: number; amount: string }[];
}

// -----------------------------------------------------------------------------
// Client benefits: packages, memberships, gift vouchers and points
// -----------------------------------------------------------------------------

/** GET /reports/client-benefits: sold in the range, and what is still owed to clients now. */
export interface ClientBenefitsReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  packages: {
    sold: number;
    soldValue: string;
    sessionsUsed: number;
    /** Active packages and their unused sessions now, at their share of the price. */
    active: number;
    sessionsLeft: number;
    valueLeft: string;
  };
  memberships: { sold: number; soldValue: string; activeNow: number };
  giftVouchers: {
    sold: number;
    soldValue: string;
    redeemed: string;
    /** Balance of active vouchers now. */
    outstanding: string;
  };
  loyalty: {
    pointsEarned: number;
    pointsRedeemed: number;
    /** Points held by clients now; null when the report is limited to some branches. */
    pointsBalance: number | null;
    balanceValue: string | null;
  };
}

// -----------------------------------------------------------------------------
// Dashboard (GET /dashboard): each section only with the permission behind it
// -----------------------------------------------------------------------------

export interface TakingsFigures {
  invoiceCount: number;
  netSales: string;
  collected: string;
}

export interface DashboardSummary {
  branchId: string | null;
  /** Local date at the branch (or the business) when asked. */
  today: string;
  currencyCode: string;
  /** reports.view */
  sales: {
    today: TakingsFigures;
    monthToDate: TakingsFigures;
    /** The same days of the month before, for comparison. */
    previousMonthToDate: TakingsFigures;
    /** The last 30 days, oldest first. */
    trend: { date: string; netSales: string; collected: string }[];
    topItems: ItemSalesRow[];
    topStaff: StaffSalesRow[];
    paymentMix: PaymentMixRow[];
  } | null;
  /** reports.financial.view */
  finance: { month: string; monthToDate: ProfitAndLossFigures; draftPayrollRuns: number } | null;
  /** inventory.view */
  stock: { lowStockCount: number; stockValue: string; uncostedProducts: number } | null;
}

/** Change from `before` to `now` in percent, one decimal; null when `before` is not positive. */
export function changePercent(now: string, before: string): string | null {
  return compareMoney(before, '0') <= 0 ? null : percentOf(subtractMoney(now, before), before);
}

// -----------------------------------------------------------------------------
// Exports (BR-F4, G-12)
// -----------------------------------------------------------------------------

export const EXPORT_FORMATS = ['csv', 'xlsx'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** What GET /data-export puts in manifest.json. */
export interface DataExportManifest {
  format: 'salon-data-export';
  version: 1;
  exportedAt: string;
  tenant: { id: string; name: string; slug: string };
  tables: { name: string; file: string; rows: number }[];
  files: { path: string; sizeBytes: number }[];
  /** Files left out because the archive reached its size limit. */
  filesSkipped: number;
}

/** Amount × count helper for the UI and tests: a money string times an integer. */
export const multiplyMoney = (amount: string, times: number): string =>
  fromCents(toCents(amount) * BigInt(times));
