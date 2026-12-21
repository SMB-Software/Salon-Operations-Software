/**
 * Checkout pricing engine (BR-S3): discounts, service charge and taxes.
 *
 * One implementation for both apps: the API computes and freezes invoices
 * with it (authoritative), and the point of sale shows the same figures while
 * the cart is built, with no round trip (useful on poor connections, ADR-014).
 *
 * Money is exact: amounts are decimal strings in, integer cents (BigInt)
 * inside, decimal strings out. Rounding is half-up to the cent, per line, so
 * an invoice's totals are always the sums of its stored lines.
 *
 * Per line, in order:
 *  1. gross    = round(quantity × unit price)
 *  2. line discount (percentage of gross, or an amount), at most the gross
 *  3. membership discount (Phase 5): the client's member rate, on service
 *     lines only, of what is left after the line discount
 *  4. invoice discount, shared across discountable lines in proportion to
 *     what is left of each (largest remainder, so the shares add up exactly)
 *  5. after discounts the line is G. Gift voucher lines are not revenue (the
 *     voucher is a liability until redeemed): no discount, service charge or tax.
 *  6. net      = G when prices exclude tax; G / (1 + Σ tax rates) when they include it
 *  7. service charge = round(net × service charge rate)
 *  8. each tax = round((net + service charge) × rate). Service charge is taxed.
 *     With prices including tax, the tax inside G is exactly G − net (the last
 *     tax takes the rounding remainder), plus tax on the service charge.
 *  9. line total = net + service charge + Σ taxes
 */

export const DISCOUNT_TYPES = ['PERCENT', 'AMOUNT'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export interface Discount {
  type: DiscountType;
  /** Percentage ("10", "12.5") or amount ("500.00"), as a decimal string. */
  value: string;
}

/**
 * SERVICE: a service done (a package redemption is a SERVICE line at price 0).
 * GIFT_VOUCHER: sells a voucher (a liability). CUSTOM: typed at the till.
 * PACKAGE, MEMBERSHIP (Phase 5): sell a package of sessions or a membership.
 * PRODUCT (Phase 6): sells a retail product from the branch's stock.
 */
export const INVOICE_ITEM_TYPES = [
  'SERVICE',
  'GIFT_VOUCHER',
  'CUSTOM',
  'PACKAGE',
  'MEMBERSHIP',
  'PRODUCT',
] as const;
export type InvoiceItemType = (typeof INVOICE_ITEM_TYPES)[number];

export interface PricingTax {
  id: string;
  name: string;
  /** Percentage, e.g. "18.0000". */
  rate: string;
}

export interface PricingLineInput {
  type: InvoiceItemType;
  /** Decimal string, up to 3 decimals. */
  quantity: string;
  unitPrice: string;
  discount?: Discount | null;
}

export interface PricingInput {
  pricesIncludeTax: boolean;
  /** Percentage, or null for none. */
  serviceChargeRate: string | null;
  taxes: readonly PricingTax[];
  lines: readonly PricingLineInput[];
  invoiceDiscount?: Discount | null;
  /** The client's membership discount (a percentage) on service lines, or null. */
  memberDiscountRate?: string | null;
}

export interface PricedLineTax {
  taxId: string;
  name: string;
  rate: string;
  taxableAmount: string;
  amount: string;
}

export interface PricedLine {
  gross: string;
  /** Line discount, membership discount and this line's share of the invoice discount. */
  discountAmount: string;
  /** The membership discount (part of discountAmount). */
  memberDiscountAmount: string;
  invoiceDiscountShare: string;
  netAmount: string;
  serviceChargeAmount: string;
  taxAmount: string;
  lineTotal: string;
  taxes: PricedLineTax[];
}

export interface TaxSummary {
  taxId: string;
  name: string;
  rate: string;
  taxableAmount: string;
  amount: string;
}

export interface PricingResult {
  lines: PricedLine[];
  /** Σ gross. */
  subtotal: string;
  discountTotal: string;
  /** The invoice-level discount amount (part of discountTotal). */
  invoiceDiscountAmount: string;
  /** The membership discount over all lines (part of discountTotal). */
  memberDiscountTotal: string;
  netTotal: string;
  serviceChargeTotal: string;
  taxTotal: string;
  total: string;
  taxSummary: TaxSummary[];
}

/** A rule the cart breaks; `reason` matches the API's 422 reason. */
export class PricingError extends Error {
  constructor(
    readonly reason:
      'INVALID_AMOUNT' | 'DISCOUNT_TOO_LARGE' | 'VOUCHER_NOT_DISCOUNTABLE' | 'EMPTY_INVOICE',
    message: string,
  ) {
    super(message);
    this.name = 'PricingError';
  }
}

// -----------------------------------------------------------------------------
// Exact decimal helpers
// -----------------------------------------------------------------------------

const MONEY_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
const RATE_PATTERN = /^\d{1,3}(\.\d{1,4})?$/;
const QUANTITY_PATTERN = /^\d{1,9}(\.\d{1,3})?$/;

/** Rates are percentages scaled by 10⁴ ("18.5" → 185000n); a fraction is rate / 10⁶. */
const RATE_ONE = 1_000_000n;

function parseScaled(value: string, scale: number, pattern: RegExp, what: string): bigint {
  if (!pattern.test(value)) throw new PricingError('INVALID_AMOUNT', `Invalid ${what}: ${value}`);
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(scale, '0'));
}

/** "1234.5" → 123450n cents; "-12.5" → -1250n (sums and differences may be negative). */
export const toCents = (amount: string): bigint =>
  amount.startsWith('-')
    ? -parseScaled(amount.slice(1), 2, MONEY_PATTERN, 'amount')
    : parseScaled(amount, 2, MONEY_PATTERN, 'amount');

/** 123450n → "1234.50". */
export function fromCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/** A price or discount input: never negative. */
const toAmount = (amount: string): bigint => parseScaled(amount, 2, MONEY_PATTERN, 'amount');
const toRate = (rate: string): bigint => parseScaled(rate, 4, RATE_PATTERN, 'rate');
const toQuantity = (quantity: string): bigint =>
  parseScaled(quantity, 3, QUANTITY_PATTERN, 'quantity');

/** n / d rounded half-up, for n ≥ 0 and d > 0. */
export function divRound(n: bigint, d: bigint): bigint {
  return (2n * n + d) / (2n * d);
}

/** Shares `total` across `weights` in proportion, exactly (largest remainder, ties to the first). */
export function allocate(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum === 0n || total === 0n) return weights.map(() => 0n);
  const shares = weights.map((w) => (total * w) / sum);
  const remainders = weights.map((w, i) => ({ i, r: (total * w) % sum }));
  let left = total - shares.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (left === 0n) break;
    shares[i]! += 1n;
    left -= 1n;
  }
  return shares;
}

function discountAmount(base: bigint, discount: Discount | null | undefined): bigint {
  if (!discount) return 0n;
  if (discount.type === 'PERCENT' && toRate(discount.value) > RATE_ONE) {
    throw new PricingError('DISCOUNT_TOO_LARGE', 'A discount cannot be more than 100%');
  }
  const amount =
    discount.type === 'PERCENT'
      ? divRound(base * toRate(discount.value), RATE_ONE)
      : toAmount(discount.value);
  if (amount > base) {
    throw new PricingError('DISCOUNT_TOO_LARGE', 'A discount cannot be more than the price');
  }
  return amount;
}

/** Whether a line earns revenue (discounts, service charge and tax apply). */
export const isRevenueItem = (type: InvoiceItemType): boolean => type !== 'GIFT_VOUCHER';

/** Lines a membership discount applies to: services (not packages, memberships or vouchers). */
export const isMemberDiscountable = (type: InvoiceItemType): boolean => type === 'SERVICE';

// -----------------------------------------------------------------------------
// Engine
// -----------------------------------------------------------------------------

export function priceInvoice(input: PricingInput): PricingResult {
  if (!input.lines.length) throw new PricingError('EMPTY_INVOICE', 'Add at least one item');
  const taxes = input.taxes.map((t) => ({ ...t, bp: toRate(t.rate) }));
  const taxRateSum = taxes.reduce((sum, t) => sum + t.bp, 0n);
  const serviceRate = input.serviceChargeRate ? toRate(input.serviceChargeRate) : 0n;
  const memberRate = input.memberDiscountRate ? toRate(input.memberDiscountRate) : 0n;
  if (memberRate > RATE_ONE) {
    throw new PricingError('DISCOUNT_TOO_LARGE', 'A discount cannot be more than 100%');
  }

  // 1–2. Gross and line discounts.
  const staged = input.lines.map((line) => {
    const gross = divRound(toQuantity(line.quantity) * toAmount(line.unitPrice), 1000n);
    if (!isRevenueItem(line.type) && line.discount) {
      throw new PricingError('VOUCHER_NOT_DISCOUNTABLE', 'Gift vouchers cannot be discounted');
    }
    const lineDiscount = discountAmount(gross, line.discount);
    // 3. Membership discount on what is left of a service line.
    const afterLineDiscount = gross - lineDiscount;
    const member = isMemberDiscountable(line.type)
      ? divRound(afterLineDiscount * memberRate, RATE_ONE)
      : 0n;
    return {
      line,
      gross,
      lineDiscount: lineDiscount + member,
      member,
      afterLine: afterLineDiscount - member,
    };
  });

  // 4. Invoice discount over revenue lines.
  const weights = staged.map((s) => (isRevenueItem(s.line.type) ? s.afterLine : 0n));
  const discountable = weights.reduce((a, b) => a + b, 0n);
  const invoiceDiscount = discountAmount(discountable, input.invoiceDiscount);
  const shares = allocate(invoiceDiscount, weights);

  // 5–9. Net, service charge, taxes.
  const lines = staged.map((s, index) => {
    const share = shares[index]!;
    const g = s.afterLine - share;
    const revenue = isRevenueItem(s.line.type);
    if (!revenue) {
      return priced(s.gross, s.lineDiscount + share, s.member, share, g, 0n, []);
    }

    const net = input.pricesIncludeTax ? divRound(g * RATE_ONE, RATE_ONE + taxRateSum) : g;
    const serviceCharge = divRound(net * serviceRate, RATE_ONE);
    const embedded = g - net; // tax inside the price (0 when prices exclude tax)
    let embeddedLeft = embedded;
    const lineTaxes = taxes.map((tax, i) => {
      let goodsTax: bigint;
      if (!input.pricesIncludeTax) {
        goodsTax = 0n;
      } else if (i === taxes.length - 1) {
        goodsTax = embeddedLeft;
      } else {
        goodsTax = divRound(net * tax.bp, RATE_ONE);
        embeddedLeft -= goodsTax;
      }
      const amount = input.pricesIncludeTax
        ? goodsTax + divRound(serviceCharge * tax.bp, RATE_ONE)
        : divRound((net + serviceCharge) * tax.bp, RATE_ONE);
      return { tax, taxable: net + serviceCharge, amount };
    });
    return priced(s.gross, s.lineDiscount + share, s.member, share, net, serviceCharge, lineTaxes);
  });

  const sum = (pick: (l: (typeof lines)[number]) => bigint) =>
    lines.reduce((total, l) => total + pick(l), 0n);
  const taxSummary = taxes.map((tax, i) => ({
    taxId: tax.id,
    name: tax.name,
    rate: tax.rate,
    taxableAmount: fromCents(sum((l) => l.taxes[i]?.taxable ?? 0n)),
    amount: fromCents(sum((l) => l.taxes[i]?.amount ?? 0n)),
  }));

  return {
    lines: lines.map((l) => l.out),
    subtotal: fromCents(sum((l) => l.gross)),
    discountTotal: fromCents(sum((l) => l.discount)),
    invoiceDiscountAmount: fromCents(invoiceDiscount),
    memberDiscountTotal: fromCents(sum((l) => l.member)),
    netTotal: fromCents(sum((l) => l.net)),
    serviceChargeTotal: fromCents(sum((l) => l.serviceCharge)),
    taxTotal: fromCents(sum((l) => l.tax)),
    total: fromCents(sum((l) => l.total)),
    taxSummary,
  };
}

function priced(
  gross: bigint,
  discount: bigint,
  member: bigint,
  share: bigint,
  net: bigint,
  serviceCharge: bigint,
  taxes: { tax: PricingTax & { bp: bigint }; taxable: bigint; amount: bigint }[],
) {
  const tax = taxes.reduce((sum, t) => sum + t.amount, 0n);
  const total = net + serviceCharge + tax;
  return {
    gross,
    discount,
    member,
    net,
    serviceCharge,
    tax,
    total,
    taxes,
    out: {
      gross: fromCents(gross),
      discountAmount: fromCents(discount),
      memberDiscountAmount: fromCents(member),
      invoiceDiscountShare: fromCents(share),
      netAmount: fromCents(net),
      serviceChargeAmount: fromCents(serviceCharge),
      taxAmount: fromCents(tax),
      lineTotal: fromCents(total),
      taxes: taxes.map((t) => ({
        taxId: t.tax.id,
        name: t.tax.name,
        rate: t.tax.rate,
        taxableAmount: fromCents(t.taxable),
        amount: fromCents(t.amount),
      })),
    } satisfies PricedLine,
  };
}

/**
 * Splits a refund of part of a line into net, service charge and tax in the
 * line's proportions (credit notes). The parts add up to `amount` exactly.
 */
export function splitRefund(
  amount: string,
  line: { netAmount: string; serviceChargeAmount: string; taxAmount: string; lineTotal: string },
): { netAmount: string; serviceChargeAmount: string; taxAmount: string } {
  const a = toCents(amount);
  const total = toCents(line.lineTotal);
  if (total === 0n) return { netAmount: '0.00', serviceChargeAmount: '0.00', taxAmount: '0.00' };
  const [net = 0n, serviceCharge = 0n, tax = 0n] = allocate(a, [
    toCents(line.netAmount),
    toCents(line.serviceChargeAmount),
    toCents(line.taxAmount),
  ]);
  return {
    netAmount: fromCents(net),
    serviceChargeAmount: fromCents(serviceCharge),
    taxAmount: fromCents(tax),
  };
}

/** Sum of decimal strings, exactly. */
export const sumMoney = (amounts: readonly string[]): string =>
  fromCents(amounts.reduce((sum, a) => sum + toCents(a), 0n));

/** a − b, exactly (may be negative). */
export const subtractMoney = (a: string, b: string): string => fromCents(toCents(a) - toCents(b));

/** −1, 0 or 1. */
export function compareMoney(a: string, b: string): number {
  const d = toCents(a) - toCents(b);
  return d === 0n ? 0 : d < 0n ? -1 : 1;
}

/** Whether a string is a valid non-negative money amount ("2500", "2500.5", "2500.50"). */
export const isMoney = (value: unknown): value is string =>
  typeof value === 'string' && MONEY_PATTERN.test(value);

/** Whether a string is a valid percentage rate (0–100, up to 4 decimals). */
export const isRate = (value: unknown): value is string =>
  typeof value === 'string' && RATE_PATTERN.test(value) && toRate(value) <= RATE_ONE;
