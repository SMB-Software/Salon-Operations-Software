import type { Invoice } from '@salon/shared';
import { describe, expect, it } from 'vitest';
import { discountRows } from './invoice';

const invoice = (
  discountTotal: string,
  memberAmounts: string[],
  extra: Partial<Invoice> = {},
): Pick<Invoice, 'items' | 'discountTotal' | 'discountReason' | 'membership'> => ({
  discountTotal,
  discountReason: null,
  membership: null,
  items: memberAmounts.map((m) => ({ memberDiscountAmount: m })) as Invoice['items'],
  ...extra,
});

describe('discountRows', () => {
  it('lists nothing without discounts', () => {
    expect(discountRows(invoice('0.00', ['0.00']))).toEqual([]);
  });

  it('separates the member discount from the till discount', () => {
    const rows = discountRows(
      invoice('750.00', ['500.00', '0.00'], {
        discountReason: 'Loyal client',
        membership: { id: 'm', planName: 'Gold', discountRate: '10.0000' },
      }),
    );
    expect(rows).toEqual([
      ['Gold discount (10%)', '500.00'],
      ['Discount (Loyal client)', '250.00'],
    ]);
  });
});
