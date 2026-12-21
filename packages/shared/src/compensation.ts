/**
 * Employee compensation (Phase 4, BR-C1–C3): commission rules and the
 * commission engine, and the payslip calculation. Pure functions shared by
 * the API (authoritative) and the web app (previews), plus the response
 * contracts of the commissions and payroll endpoints.
 *
 * Money is exact, as in pricing.ts: decimal strings in and out, integer cents
 * inside, rounded half-up once per figure.
 */
import { divRound, fromCents, toCents } from './pricing.js';

// =============================================================================
// Commission rules
// =============================================================================

/**
 * Invoice lines that earn commission. Gift voucher sales never do (a
 * liability). PRODUCT (Phase 6): retail products sold from stock.
 */
export const COMMISSION_ITEM_TYPES = ['SERVICE', 'CUSTOM', 'PRODUCT'] as const;
export type CommissionItemType = (typeof COMMISSION_ITEM_TYPES)[number];

/** PERCENT of the line's net amount (optionally tiered), or a FIXED amount per unit. */
export const COMMISSION_CALC_TYPES = ['PERCENT', 'FIXED'] as const;
export type CommissionCalcType = (typeof COMMISSION_CALC_TYPES)[number];

/**
 * A higher rate from a month-to-date sales threshold. The rule's own rate
 * applies below the first tier. Tiers are progressive: only the part of a
 * sale above a threshold earns that tier's rate.
 */
export interface CommissionTier {
  /** Month-to-date commissionable sales from which `rate` applies. */
  fromAmount: string;
  /** Percentage. */
  rate: string;
}

/** What the engine needs of a rule. */
export interface CommissionRuleInput {
  id: string;
  itemType: CommissionItemType;
  /** Null = everyone. */
  employeeId: string | null;
  /** At most one of service and category; both null = every line of the type. */
  serviceId: string | null;
  categoryId: string | null;
  calcType: CommissionCalcType;
  /** Percentage (PERCENT). */
  rate: string | null;
  /** Per unit (FIXED). */
  fixedAmount: string | null;
  tiers: readonly CommissionTier[];
}

/** An invoice line as the engine sees it. */
export interface CommissionLineInput {
  itemType: string;
  employeeId: string | null;
  serviceId: string | null;
  /** The service's category, when it has one. */
  categoryId: string | null;
  /** Decimal string, up to 3 decimals. */
  quantity: string;
  /** After discounts, before service charge and tax: the commission base. */
  netAmount: string;
}

/**
 * How specific a rule is. The most specific matching rule wins:
 * person + service > person + category > person > service > category > everyone.
 */
export function ruleSpecificity(
  rule: Pick<CommissionRuleInput, 'employeeId' | 'serviceId' | 'categoryId'>,
): number {
  return (rule.employeeId ? 4 : 0) + (rule.serviceId ? 2 : rule.categoryId ? 1 : 0);
}

/** Whether a rule covers a line (ignores whether the rule is active: callers pass active rules). */
export function ruleMatches(rule: CommissionRuleInput, line: CommissionLineInput): boolean {
  if (rule.itemType !== line.itemType || !line.employeeId) return false;
  if (rule.employeeId && rule.employeeId !== line.employeeId) return false;
  if (rule.serviceId && rule.serviceId !== line.serviceId) return false;
  if (rule.categoryId && rule.categoryId !== line.categoryId) return false;
  return true;
}

/** The rule that pays a line: the most specific match (ties: lowest id), or null. */
export function matchCommissionRule<R extends CommissionRuleInput>(
  rules: readonly R[],
  line: CommissionLineInput,
): R | null {
  let best: R | null = null;
  for (const rule of rules) {
    if (!ruleMatches(rule, line)) continue;
    if (
      !best ||
      ruleSpecificity(rule) > ruleSpecificity(best) ||
      (ruleSpecificity(rule) === ruleSpecificity(best) && rule.id < best.id)
    ) {
      best = rule;
    }
  }
  return best;
}

/** Percentages scaled by 10⁴ ("12.5" → 125000n); a fraction is rate / 10⁶. */
const RATE_ONE = 1_000_000n;
const RATE_PATTERN = /^\d{1,3}(\.\d{1,4})?$/;
const QUANTITY_PATTERN = /^\d{1,9}(\.\d{1,3})?$/;

function scaled(value: string, scale: number, pattern: RegExp, what: string): bigint {
  if (!pattern.test(value)) throw new RangeError(`Invalid ${what}: ${value}`);
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(scale, '0'));
}
const rateOf = (rate: string) => scaled(rate, 4, RATE_PATTERN, 'rate');
const quantityOf = (quantity: string) => scaled(quantity, 3, QUANTITY_PATTERN, 'quantity');

/** n / d rounded half-up, for any sign of n and d > 0. */
const divRoundSigned = (n: bigint, d: bigint): bigint =>
  n < 0n ? -divRound(-n, d) : divRound(n, d);

export interface CommissionResult {
  /** The commission earned on the line. */
  amount: string;
  /** The line's net amount (what the commission is on). */
  baseAmount: string;
  /**
   * The percentage actually paid: the rule's rate, or for tiered rules the
   * blended rate over the tiers this sale crossed (4 decimals). Null for FIXED.
   */
  effectiveRate: string | null;
  /** Whether tiers decided the amount. */
  tiered: boolean;
}

/**
 * The commission a line earns under `rule`. `periodSalesBefore` is the
 * employee's commissionable sales earlier in the month (net of refunds); it
 * only matters for tiered rules. The result is frozen on the commission
 * record, so a later change to the rule never alters it (BR-C2).
 */
export function computeCommission(
  rule: CommissionRuleInput,
  line: Pick<CommissionLineInput, 'quantity' | 'netAmount'>,
  periodSalesBefore = '0.00',
): CommissionResult {
  const base = toCents(line.netAmount);
  if (rule.calcType === 'FIXED') {
    const perUnit = toCents(rule.fixedAmount ?? '0');
    // quantity has 3 decimals: cents × (quantity × 1000) / 1000.
    const amount = divRound(perUnit * quantityOf(line.quantity), 1000n);
    return {
      amount: fromCents(amount),
      baseAmount: fromCents(base),
      effectiveRate: null,
      tiered: false,
    };
  }

  const baseRate = rateOf(rule.rate ?? '0');
  const tiers = [...rule.tiers]
    .map((t) => ({ from: toCents(t.fromAmount), rate: rateOf(t.rate) }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  if (!tiers.length || base === 0n) {
    const amount = divRound(base * baseRate, RATE_ONE);
    return {
      amount: fromCents(amount),
      baseAmount: fromCents(base),
      effectiveRate: formatRate(baseRate),
      tiered: false,
    };
  }

  // Bands: (−∞, t1) at the base rate, [t1, t2) at tier 1, ... [tn, ∞) at tier n.
  // The sale occupies [before, before + base); each part earns its band's rate.
  const start = toCents(periodSalesBefore);
  const end = start + base;
  const bounds = [
    { from: null as bigint | null, rate: baseRate },
    ...tiers.map((t) => ({ from: t.from as bigint | null, rate: t.rate })),
  ];
  let numerator = 0n; // cents × rate (scaled 10⁶)
  let crossedTier = false;
  for (const [i, band] of bounds.entries()) {
    const lo = band.from ?? start;
    const hi = bounds[i + 1]?.from ?? end;
    const from = lo > start ? lo : start;
    const to = hi < end ? hi : end;
    if (to <= from) continue;
    if (i > 0) crossedTier = true;
    numerator += (to - from) * band.rate;
  }
  const amount = divRoundSigned(numerator, RATE_ONE);
  return {
    amount: fromCents(amount),
    baseAmount: fromCents(base),
    // Blended rate = numerator / base, as a percentage with 4 decimals.
    effectiveRate: formatRate(divRound(numerator, base)),
    tiered: crossedTier,
  };
}

/** A rate scaled by 10⁴ → "12.5000". */
function formatRate(scaledRate: bigint): string {
  const whole = scaledRate / 10_000n;
  const fraction = (scaledRate % 10_000n).toString().padStart(4, '0');
  return `${whole}.${fraction}`;
}

/**
 * The (negative) commission to take back when part of a line is refunded.
 * Proportional to the net amount credited so far, computed cumulatively so
 * the reversals of several partial refunds add up to exactly the commission
 * earned once the whole line is refunded.
 *
 * @param earned        commission earned on the line
 * @param earnedBase    the line's net amount when it earned it
 * @param reversedSoFar commission already taken back (positive)
 * @param creditedBefore net amount of the line credited by earlier refunds
 * @param credited      net amount credited by this refund
 */
export function commissionReversal(
  earned: string,
  earnedBase: string,
  reversedSoFar: string,
  creditedBefore: string,
  credited: string,
): { amount: string; baseAmount: string } {
  const e = toCents(earned);
  const base = toCents(earnedBase);
  const done = toCents(reversedSoFar);
  const before = toCents(creditedBefore);
  let now = toCents(credited);
  if (before + now > base) now = base - before > 0n ? base - before : 0n;
  const cumulative = before + now;
  const target = base === 0n || cumulative >= base ? e : divRound(e * cumulative, base);
  const take = target - done;
  return { amount: fromCents(take > 0n ? -take : 0n), baseAmount: fromCents(-now) };
}

// =============================================================================
// Commission contracts
// =============================================================================

export interface CommissionRule {
  id: string;
  name: string;
  itemType: CommissionItemType;
  employee: { id: string; fullName: string } | null;
  service: { id: string; name: string } | null;
  category: { id: string; name: string } | null;
  calcType: CommissionCalcType;
  rate: string | null;
  fixedAmount: string | null;
  tiers: CommissionTier[];
  isActive: boolean;
  /** Higher wins when several rules match a line. */
  specificity: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * COMMISSION: earned on a paid invoice line. TIP: a tip given to the person.
 * ADJUSTMENT: a manual correction with a reason. Negative amounts take money
 * back (refunds, voids, corrections).
 */
export const COMMISSION_KINDS = ['COMMISSION', 'TIP', 'ADJUSTMENT'] as const;
export type CommissionKind = (typeof COMMISSION_KINDS)[number];

export interface CommissionEntry {
  id: string;
  kind: CommissionKind;
  employeeId: string;
  employeeName: string;
  branchId: string;
  /** Local business date it counts on (payroll periods select by it). */
  earnedOn: string;
  amount: string;
  /** Net sales it was earned on (negative for refunds). 0 for tips and adjustments. */
  baseAmount: string;
  /** Frozen from the rule when earned. */
  rule: {
    id: string | null;
    name: string | null;
    calcType: CommissionCalcType | null;
    rate: string | null;
    fixedAmount: string | null;
    tiered: boolean;
  } | null;
  invoice: { id: string; number: string } | null;
  creditNoteId: string | null;
  /** The line description, or the reason of an adjustment or reversal. */
  description: string;
  /** Set on reversals: the entry taken back. */
  reversesId: string | null;
  /** The payroll that paid it out, once its run is locked. */
  settledPayrollId: string | null;
  createdBy: { userId: string | null; name: string | null };
  createdAt: string;
}

export interface CommissionTotals {
  /** Commissionable net sales (refunds deducted). */
  sales: string;
  commission: string;
  tips: string;
  adjustments: string;
  /** commission + tips + adjustments. */
  total: string;
}

export interface CommissionStatement {
  employee: { id: string; fullName: string; jobTitle: string | null };
  from: string;
  to: string;
  currencyCode: string;
  totals: CommissionTotals;
  /** Not yet paid out by a locked payroll (all dates up to `to`). */
  unsettled: string;
  entries: CommissionEntry[];
}

export interface CommissionSummaryRow extends CommissionTotals {
  employeeId: string;
  employeeName: string;
}

export interface CommissionSummary {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  rows: CommissionSummaryRow[];
  totals: CommissionTotals;
}

// =============================================================================
// Payroll
// =============================================================================

/** DRAFT: being prepared. APPROVED: signed off, figures frozen. LOCKED: paid, final. */
export const PAYROLL_STATUSES = ['DRAFT', 'APPROVED', 'LOCKED'] as const;
export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];

export const PAYROLL_ITEM_TYPES = ['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const;
export type PayrollItemType = (typeof PAYROLL_ITEM_TYPES)[number];

export const PAYROLL_ITEM_CATEGORIES = [
  'BASIC',
  'ALLOWANCE',
  'COMMISSION',
  'TIPS',
  'STATUTORY',
  'ADVANCE',
  'OTHER',
] as const;
export type PayrollItemCategory = (typeof PAYROLL_ITEM_CATEGORIES)[number];

/** EPF / ETF and the like: a percentage of statutory earnings, by the employee or the employer. */
export const CONTRIBUTION_KINDS = ['EMPLOYEE_DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const;
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];

export const SALARY_ITEM_TYPES = ['EARNING', 'DEDUCTION'] as const;
export type SalaryItemType = (typeof SALARY_ITEM_TYPES)[number];

export const ADVANCE_STATUSES = ['OPEN', 'SETTLED', 'CANCELLED'] as const;
export type AdvanceStatus = (typeof ADVANCE_STATUSES)[number];

export interface ContributionRuleInput {
  id: string;
  name: string;
  kind: ContributionKind;
  /** Percentage of the statutory earnings. */
  rate: string;
  /** Whether commission counts as statutory earnings for this contribution. */
  includesCommission: boolean;
}

export interface PayslipInput {
  basicSalary: string;
  /** Recurring lines of the salary structure. */
  structureItems: readonly {
    type: SalaryItemType;
    name: string;
    amount: string;
    statutory: boolean;
  }[];
  /** Net commission and adjustments not yet paid out (may be negative: refunds). */
  commission: string;
  /** Tips not yet paid out (may be negative: voided sales). */
  tips: string;
  /** One-off lines added to this payroll by hand. */
  manualItems: readonly {
    id?: string;
    type: SalaryItemType;
    name: string;
    amount: string;
    statutory: boolean;
  }[];
  /** Whether statutory contributions apply to this person at all. */
  statutoryApplies: boolean;
  contributions: readonly ContributionRuleInput[];
  /** Open advances, oldest first: recovered from what is left after other deductions. */
  advances: readonly { id: string; outstanding: string; installment: string | null }[];
}

export interface PayslipLine {
  type: PayrollItemType;
  category: PayrollItemCategory;
  name: string;
  amount: string;
  /** Statutory lines: the rate and the earnings it applied to. */
  rate: string | null;
  baseAmount: string | null;
  contributionRuleId: string | null;
  advanceId: string | null;
  /** The manual item this line repeats. */
  manualItemId: string | null;
  statutory: boolean;
}

export interface PayslipResult {
  lines: PayslipLine[];
  grossPay: string;
  totalDeductions: string;
  employerContributions: string;
  /** gross − deductions. Negative when clawbacks exceed earnings (cannot be approved). */
  netPay: string;
  /** The statutory earnings contributions were computed on (without commission). */
  statutoryEarnings: string;
}

const line = (
  partial: Pick<PayslipLine, 'type' | 'category' | 'name' | 'amount'> & Partial<PayslipLine>,
): PayslipLine => ({
  rate: null,
  baseAmount: null,
  contributionRuleId: null,
  advanceId: null,
  manualItemId: null,
  statutory: false,
  ...partial,
});

/**
 * One person's payslip for a period (BR-C3): basic salary, recurring
 * allowances and deductions, commission and tips not yet paid out, manual
 * lines, statutory contributions (tenant rules such as EPF/ETF, never
 * hard-coded) and advance recovery. Commission or tips below zero (refunds
 * after an earlier payout) become a clawback deduction.
 *
 * Statutory earnings = basic + statutory allowances + statutory manual
 * earnings (+ commission for rules that include it). Advances are recovered
 * last, in installments, never taking net pay below zero.
 */
export function computePayslip(input: PayslipInput): PayslipResult {
  const lines: PayslipLine[] = [];
  const basic = toCents(input.basicSalary);
  let statutoryBase = 0n;

  if (basic > 0n) {
    lines.push(
      line({
        type: 'EARNING',
        category: 'BASIC',
        name: 'Basic salary',
        amount: fromCents(basic),
        statutory: true,
      }),
    );
    statutoryBase += basic;
  }
  for (const item of input.structureItems) {
    if (item.type !== 'EARNING' || toCents(item.amount) === 0n) continue;
    lines.push(
      line({
        type: 'EARNING',
        category: 'ALLOWANCE',
        name: item.name,
        amount: item.amount,
        statutory: item.statutory,
      }),
    );
    if (item.statutory) statutoryBase += toCents(item.amount);
  }
  const commission = toCents(input.commission);
  const tips = toCents(input.tips);
  if (commission > 0n) {
    lines.push(
      line({
        type: 'EARNING',
        category: 'COMMISSION',
        name: 'Commission',
        amount: fromCents(commission),
      }),
    );
  }
  if (tips > 0n) {
    lines.push(line({ type: 'EARNING', category: 'TIPS', name: 'Tips', amount: fromCents(tips) }));
  }
  for (const item of input.manualItems) {
    if (item.type !== 'EARNING') continue;
    lines.push(
      line({
        type: 'EARNING',
        category: 'OTHER',
        name: item.name,
        amount: item.amount,
        statutory: item.statutory,
        manualItemId: item.id ?? null,
      }),
    );
    if (item.statutory) statutoryBase += toCents(item.amount);
  }

  // Deductions: clawbacks, statutory, recurring, manual; advances last.
  if (commission < 0n) {
    lines.push(
      line({
        type: 'DEDUCTION',
        category: 'COMMISSION',
        name: 'Commission taken back',
        amount: fromCents(-commission),
      }),
    );
  }
  if (tips < 0n) {
    lines.push(
      line({
        type: 'DEDUCTION',
        category: 'TIPS',
        name: 'Tips taken back',
        amount: fromCents(-tips),
      }),
    );
  }
  if (input.statutoryApplies) {
    for (const rule of input.contributions) {
      const ruleBase =
        statutoryBase + (rule.includesCommission && commission > 0n ? commission : 0n);
      const amount = divRound(ruleBase * rateOf(rule.rate), RATE_ONE);
      if (amount === 0n) continue;
      lines.push(
        line({
          type: rule.kind === 'EMPLOYEE_DEDUCTION' ? 'DEDUCTION' : 'EMPLOYER_CONTRIBUTION',
          category: 'STATUTORY',
          name: rule.name,
          amount: fromCents(amount),
          rate: rule.rate,
          baseAmount: fromCents(ruleBase),
          contributionRuleId: rule.id,
        }),
      );
    }
  }
  for (const item of input.structureItems) {
    if (item.type !== 'DEDUCTION' || toCents(item.amount) === 0n) continue;
    lines.push(
      line({ type: 'DEDUCTION', category: 'OTHER', name: item.name, amount: item.amount }),
    );
  }
  for (const item of input.manualItems) {
    if (item.type !== 'DEDUCTION') continue;
    lines.push(
      line({
        type: 'DEDUCTION',
        category: 'OTHER',
        name: item.name,
        amount: item.amount,
        manualItemId: item.id ?? null,
      }),
    );
  }

  const sum = (type: PayrollItemType) =>
    lines.filter((l) => l.type === type).reduce((s, l) => s + toCents(l.amount), 0n);
  let available = sum('EARNING') - sum('DEDUCTION');
  for (const advance of input.advances) {
    if (available <= 0n) break;
    const outstanding = toCents(advance.outstanding);
    const installment = advance.installment ? toCents(advance.installment) : outstanding;
    let take = installment < outstanding ? installment : outstanding;
    if (take > available) take = available;
    if (take <= 0n) continue;
    lines.push(
      line({
        type: 'DEDUCTION',
        category: 'ADVANCE',
        name: 'Advance recovery',
        amount: fromCents(take),
        advanceId: advance.id,
      }),
    );
    available -= take;
  }

  const gross = sum('EARNING');
  const deductions = sum('DEDUCTION');
  return {
    lines,
    grossPay: fromCents(gross),
    totalDeductions: fromCents(deductions),
    employerContributions: fromCents(sum('EMPLOYER_CONTRIBUTION')),
    netPay: fromCents(gross - deductions),
    statutoryEarnings: fromCents(statutoryBase),
  };
}

/** "2026-12" → the first and last local dates of that month. */
export function monthRange(month: string): { start: string; end: string } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new RangeError(`Invalid month: ${month}`);
  const year = Number(match[1]);
  const m = Number(match[2]);
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return {
    start: `${match[1]}-${match[2]}-01`,
    end: `${match[1]}-${match[2]}-${String(last).padStart(2, '0')}`,
  };
}

export const isMonth = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

// --- Payroll contracts --------------------------------------------------------

export interface SalaryStructureItem {
  id: string;
  type: SalaryItemType;
  name: string;
  amount: string;
  /** Counts as statutory earnings (EPF/ETF base). Earnings only. */
  statutory: boolean;
}

export interface SalaryStructure {
  id: string;
  employeeId: string;
  /** Applies to payroll periods ending on or after this date, until a later one starts. */
  effectiveFrom: string;
  basicSalary: string;
  statutoryApplies: boolean;
  notes: string | null;
  items: SalaryStructureItem[];
  createdAt: string;
  updatedAt: string;
}

export interface PayrollEmployee {
  id: string;
  fullName: string;
  jobTitle: string | null;
  branchId: string;
  status: 'ACTIVE' | 'INACTIVE';
  /** The structure in force today (or the next one, if none yet). */
  salary: SalaryStructure | null;
  outstandingAdvances: string;
}

export interface ContributionRule {
  id: string;
  name: string;
  kind: ContributionKind;
  rate: string;
  includesCommission: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface EmployeeAdvance {
  id: string;
  employeeId: string;
  employeeName: string;
  amount: string;
  issuedOn: string;
  reason: string;
  /** Recovered per payroll; null = all at once. */
  installmentAmount: string | null;
  recoveredAmount: string;
  outstanding: string;
  status: AdvanceStatus;
  createdBy: { userId: string | null; name: string | null };
  createdAt: string;
}

export interface PayrollItem {
  id: string;
  type: PayrollItemType;
  category: PayrollItemCategory;
  name: string;
  amount: string;
  rate: string | null;
  baseAmount: string | null;
  advanceId: string | null;
  /** Added by hand to this payroll (can be removed while the run is a draft). */
  isManual: boolean;
  statutory: boolean;
}

export interface PayrollSummary {
  id: string;
  employeeId: string;
  employeeName: string;
  jobTitle: string | null;
  branchId: string;
  basicSalary: string;
  commissionTotal: string;
  tipTotal: string;
  grossPay: string;
  totalDeductions: string;
  employerContributions: string;
  netPay: string;
}

export interface Payroll extends PayrollSummary {
  items: PayrollItem[];
}

export interface PayrollRunSummary {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: PayrollStatus;
  currencyCode: string;
  employeeCount: number;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  totalEmployer: string;
  calculatedAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  lockedAt: string | null;
  lockedBy: string | null;
  createdAt: string;
}

export interface PayrollRun extends PayrollRunSummary {
  payrolls: Payroll[];
}

/** GET /payroll/payslips/:id: one payroll with what is printed around it. */
export interface Payslip {
  payroll: Payroll;
  run: Pick<PayrollRunSummary, 'id' | 'name' | 'startDate' | 'endDate' | 'status' | 'currencyCode'>;
  business: { name: string; legalName: string | null; addressLines: string[] };
  branchName: string | null;
}
