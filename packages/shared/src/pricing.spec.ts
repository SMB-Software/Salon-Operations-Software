import { describe, expect, it } from 'vitest';
import {
  allocate,
  compareMoney,
  divRound,
  fromCents,
  isMoney,
  isRate,
  priceInvoice,
  PricingError,
  type PricingInput,
  splitRefund,
  sumMoney,
  toCents,
} from './pricing.js';

const VAT = { id: 'vat', name: 'VAT', rate: '18' };
const SSCL = { id: 'sscl', name: 'SSCL', rate: '2.5' };

const base = (overrides: Partial<PricingInput> = {}): PricingInput => ({
  pricesIncludeTax: false,
  serviceChargeRate: null,
  taxes: [],
  lines: [{ type: 'SERVICE', quantity: '1', unitPrice: '2500' }],
  ...overrides,
});

/** Every invoice total must be the sum of its lines, and each line add up. */
function expectConsistent(result: ReturnType<typeof priceInvoice>) {
  const sum = (pick: (l: (typeof result.lines)[number]) => string) =>
    sumMoney(result.lines.map(pick));
  expect(sum((l) => l.gross)).toBe(result.subtotal);
  expect(sum((l) => l.discountAmount)).toBe(result.discountTotal);
  expect(sum((l) => l.netAmount)).toBe(result.netTotal);
  expect(sum((l) => l.serviceChargeAmount)).toBe(result.serviceChargeTotal);
  expect(sum((l) => l.taxAmount)).toBe(result.taxTotal);
  expect(sum((l) => l.lineTotal)).toBe(result.total);
  for (const line of result.lines) {
    expect(sumMoney([line.netAmount, line.serviceChargeAmount, line.taxAmount])).toBe(
      line.lineTotal,
    );
    expect(sumMoney(line.taxes.map((t) => t.amount))).toBe(line.taxAmount);
  }
  expect(sumMoney(result.taxSummary.map((t) => t.amount))).toBe(result.taxTotal);
}

describe('money helpers', () => {
  it('parses and prints exact amounts', () => {
    expect(toCents('2500')).toBe(250000n);
    expect(toCents('0.5')).toBe(50n);
    expect(fromCents(250005n)).toBe('2500.05');
    expect(fromCents(-150n)).toBe('-1.50');
    expect(() => toCents('1.234')).toThrow(PricingError);
    expect(toCents('-1.5')).toBe(-150n);
    expect(() => toCents('--1')).toThrow(PricingError);
    expect(sumMoney(['-50', '20.25'])).toBe('-29.75');
  });

  it('never prices a negative amount', () => {
    expect(() =>
      priceInvoice({
        pricesIncludeTax: false,
        serviceChargeRate: null,
        taxes: [],
        lines: [{ type: 'CUSTOM', quantity: '1', unitPrice: '-10', discount: null }],
        invoiceDiscount: null,
      }),
    ).toThrow(PricingError);
  });

  it('rounds half up', () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(4n, 3n)).toBe(1n);
    expect(divRound(5n, 3n)).toBe(2n);
  });

  it('allocates exactly, largest remainder first', () => {
    expect(allocate(100n, [1n, 1n, 1n])).toEqual([34n, 33n, 33n]);
    expect(allocate(10n, [0n, 5n, 5n])).toEqual([0n, 5n, 5n]);
    expect(allocate(0n, [3n, 4n])).toEqual([0n, 0n]);
  });

  it('validates money and rates', () => {
    expect(isMoney('2500.50')).toBe(true);
    expect(isMoney('2500.505')).toBe(false);
    expect(isMoney(2500)).toBe(false);
    expect(isRate('18')).toBe(true);
    expect(isRate('100')).toBe(true);
    expect(isRate('100.0001')).toBe(false);
    expect(compareMoney('10', '9.99')).toBe(1);
    expect(sumMoney(['0.10', '0.20'])).toBe('0.30');
  });
});

describe('priceInvoice', () => {
  it('prices a plain line', () => {
    const r = priceInvoice(base());
    expect(r).toMatchObject({ subtotal: '2500.00', total: '2500.00', taxTotal: '0.00' });
    expectConsistent(r);
  });

  it('multiplies quantity and rounds the gross', () => {
    const r = priceInvoice(base({ lines: [{ type: 'CUSTOM', quantity: '3', unitPrice: '0.33' }] }));
    expect(r.subtotal).toBe('0.99');
    const half = priceInvoice(
      base({ lines: [{ type: 'CUSTOM', quantity: '1.5', unitPrice: '0.33' }] }),
    );
    expect(half.subtotal).toBe('0.50'); // 0.495 → 0.50
  });

  it('applies service charge and taxes on top when prices exclude tax', () => {
    const r = priceInvoice(base({ serviceChargeRate: '10', taxes: [VAT] }));
    // net 2500, SC 250, VAT 18% of 2750 = 495
    expect(r.lines[0]).toMatchObject({
      netAmount: '2500.00',
      serviceChargeAmount: '250.00',
      taxAmount: '495.00',
      lineTotal: '3245.00',
    });
    expect(r.taxSummary).toEqual([
      { taxId: 'vat', name: 'VAT', rate: '18', taxableAmount: '2750.00', amount: '495.00' },
    ]);
    expectConsistent(r);
  });

  it('applies several taxes independently on the same base', () => {
    const r = priceInvoice(base({ taxes: [VAT, SSCL] }));
    expect(r.lines[0]!.taxes.map((t) => t.amount)).toEqual(['450.00', '62.50']);
    expect(r.total).toBe('3012.50');
    expectConsistent(r);
  });

  it('extracts tax from prices that include it, exactly', () => {
    const r = priceInvoice(base({ pricesIncludeTax: true, taxes: [VAT] }));
    // 2500 / 1.18 = 2118.644 → 2118.64; tax = 381.36
    expect(r.lines[0]).toMatchObject({
      netAmount: '2118.64',
      taxAmount: '381.36',
      lineTotal: '2500.00',
    });
    expectConsistent(r);
  });

  it('keeps the shelf price as the total with two included taxes', () => {
    const r = priceInvoice(base({ pricesIncludeTax: true, taxes: [VAT, SSCL] }));
    expect(r.total).toBe('2500.00');
    expect(sumMoney([r.lines[0]!.netAmount, r.lines[0]!.taxAmount])).toBe('2500.00');
    expectConsistent(r);
  });

  it('adds a taxed service charge on top of tax-inclusive prices', () => {
    const r = priceInvoice(base({ pricesIncludeTax: true, taxes: [VAT], serviceChargeRate: '10' }));
    // net 2118.64; SC 211.86; tax 381.36 + 18% of 211.86 (38.13)
    expect(r.lines[0]).toMatchObject({
      serviceChargeAmount: '211.86',
      taxAmount: '419.49',
      lineTotal: '2749.99',
    });
    expectConsistent(r);
  });

  it('applies line discounts by percentage or amount', () => {
    const r = priceInvoice(
      base({
        lines: [
          {
            type: 'SERVICE',
            quantity: '1',
            unitPrice: '2500',
            discount: { type: 'PERCENT', value: '10' },
          },
          {
            type: 'SERVICE',
            quantity: '1',
            unitPrice: '1000',
            discount: { type: 'AMOUNT', value: '100' },
          },
        ],
      }),
    );
    expect(r.lines.map((l) => l.discountAmount)).toEqual(['250.00', '100.00']);
    expect(r).toMatchObject({ subtotal: '3500.00', discountTotal: '350.00', total: '3150.00' });
    expectConsistent(r);
  });

  it('shares an invoice discount across lines so the shares add up exactly', () => {
    const r = priceInvoice(
      base({
        lines: [
          { type: 'SERVICE', quantity: '1', unitPrice: '1000' },
          { type: 'SERVICE', quantity: '1', unitPrice: '1000' },
          { type: 'SERVICE', quantity: '1', unitPrice: '1000' },
        ],
        invoiceDiscount: { type: 'AMOUNT', value: '100' },
      }),
    );
    expect(r.lines.map((l) => l.invoiceDiscountShare)).toEqual(['33.34', '33.33', '33.33']);
    expect(r).toMatchObject({ invoiceDiscountAmount: '100.00', total: '2900.00' });
    expectConsistent(r);
  });

  it('never discounts, charges or taxes gift vouchers', () => {
    const r = priceInvoice(
      base({
        serviceChargeRate: '10',
        taxes: [VAT],
        lines: [
          { type: 'SERVICE', quantity: '1', unitPrice: '1000' },
          { type: 'GIFT_VOUCHER', quantity: '1', unitPrice: '5000' },
        ],
        invoiceDiscount: { type: 'PERCENT', value: '10' },
      }),
    );
    expect(r.lines[1]).toMatchObject({
      discountAmount: '0.00',
      serviceChargeAmount: '0.00',
      taxAmount: '0.00',
      lineTotal: '5000.00',
    });
    expect(r.lines[0]!.discountAmount).toBe('100.00');
    expectConsistent(r);
    expect(() =>
      priceInvoice(
        base({
          lines: [
            {
              type: 'GIFT_VOUCHER',
              quantity: '1',
              unitPrice: '5000',
              discount: { type: 'AMOUNT', value: '1' },
            },
          ],
        }),
      ),
    ).toThrow(expect.objectContaining({ reason: 'VOUCHER_NOT_DISCOUNTABLE' }));
  });

  it('refuses discounts larger than the price, and empty carts', () => {
    const tooMuch = (discount: PricingInput['invoiceDiscount']) => () =>
      priceInvoice(base({ invoiceDiscount: discount }));
    expect(tooMuch({ type: 'AMOUNT', value: '2500.01' })).toThrow(
      expect.objectContaining({ reason: 'DISCOUNT_TOO_LARGE' }),
    );
    expect(tooMuch({ type: 'PERCENT', value: '101' })).toThrow(PricingError);
    expect(tooMuch({ type: 'PERCENT', value: '100' })().total).toBe('0.00');
    expect(() => priceInvoice(base({ lines: [] }))).toThrow(
      expect.objectContaining({ reason: 'EMPTY_INVOICE' }),
    );
  });

  it('stays consistent across many awkward prices', () => {
    const prices = ['0.01', '0.99', '1.05', '333.33', '1999.99', '12345.67'];
    for (const pricesIncludeTax of [false, true]) {
      for (const unitPrice of prices) {
        const r = priceInvoice({
          pricesIncludeTax,
          serviceChargeRate: '7.5',
          taxes: [VAT, SSCL],
          lines: [
            { type: 'SERVICE', quantity: '1', unitPrice },
            {
              type: 'CUSTOM',
              quantity: '2',
              unitPrice,
              discount: { type: 'PERCENT', value: '12.5' },
            },
            { type: 'GIFT_VOUCHER', quantity: '1', unitPrice: '1000' },
          ],
          invoiceDiscount: { type: 'PERCENT', value: '3' },
        });
        expectConsistent(r);
      }
    }
  });
});

describe('splitRefund', () => {
  it('splits a partial refund in the line’s proportions, exactly', () => {
    const line = {
      netAmount: '2500.00',
      serviceChargeAmount: '250.00',
      taxAmount: '495.00',
      lineTotal: '3245.00',
    };
    const part = splitRefund('1000', line);
    expect(sumMoney([part.netAmount, part.serviceChargeAmount, part.taxAmount])).toBe('1000.00');
    expect(part.taxAmount).toBe('152.54');
    expect(splitRefund('3245', line)).toEqual({
      netAmount: '2500.00',
      serviceChargeAmount: '250.00',
      taxAmount: '495.00',
    });
  });
});

describe('membership discount (Phase 5)', () => {
  it('takes the member rate off service lines only, after the line discount', () => {
    const result = priceInvoice(
      base({
        memberDiscountRate: '10',
        lines: [
          {
            type: 'SERVICE',
            quantity: '1',
            unitPrice: '2500',
            discount: { type: 'AMOUNT', value: '500' },
          },
          { type: 'CUSTOM', quantity: '1', unitPrice: '1000' },
          { type: 'PACKAGE', quantity: '1', unitPrice: '10000' },
          { type: 'GIFT_VOUCHER', quantity: '1', unitPrice: '5000' },
        ],
      }),
    );
    expect(result.lines.map((l) => l.memberDiscountAmount)).toEqual([
      '200.00',
      '0.00',
      '0.00',
      '0.00',
    ]);
    expect(result.lines[0]!.discountAmount).toBe('700.00');
    expect(result.lines[0]!.netAmount).toBe('1800.00');
    expect(result.memberDiscountTotal).toBe('200.00');
    expect(result.discountTotal).toBe('700.00');
    expectConsistent(result);
  });

  it('applies before the invoice discount, which shares what is left', () => {
    const result = priceInvoice(
      base({
        memberDiscountRate: '20',
        invoiceDiscount: { type: 'PERCENT', value: '10' },
        taxes: [VAT],
        lines: [
          { type: 'SERVICE', quantity: '1', unitPrice: '1000' },
          { type: 'CUSTOM', quantity: '1', unitPrice: '1000' },
        ],
      }),
    );
    // Service: 1000 − 200 member = 800; custom 1000. Invoice 10% of 1800 = 180.
    expect(result.invoiceDiscountAmount).toBe('180.00');
    expect(result.lines[0]!.netAmount).toBe('720.00');
    expect(result.lines[1]!.netAmount).toBe('900.00');
    expect(result.memberDiscountTotal).toBe('200.00');
    expect(result.discountTotal).toBe('380.00');
    expectConsistent(result);
  });

  it('gives nothing on a package redemption (a price-0 line) and refuses more than 100%', () => {
    const result = priceInvoice(
      base({
        memberDiscountRate: '15',
        lines: [{ type: 'SERVICE', quantity: '1', unitPrice: '0' }],
      }),
    );
    expect(result.total).toBe('0.00');
    expect(result.memberDiscountTotal).toBe('0.00');
    expect(() => priceInvoice(base({ memberDiscountRate: '100.5' }))).toThrow(PricingError);
  });

  it('works with prices that include tax', () => {
    const result = priceInvoice(
      base({
        pricesIncludeTax: true,
        memberDiscountRate: '10',
        taxes: [VAT, SSCL],
        lines: [{ type: 'SERVICE', quantity: '3', unitPrice: '1999.99' }],
      }),
    );
    expect(result.lines[0]!.memberDiscountAmount).toBe('600.00');
    expectConsistent(result);
  });
});
