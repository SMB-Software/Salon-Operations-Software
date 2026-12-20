import type { CheckoutSettings } from '@salon/shared';
import { describe, expect, it } from 'vitest';
import { type Cart, EMPTY_CART, priceCart, tipTotal, toCheckoutItems } from './cart';

const settings: CheckoutSettings = {
  branchId: 'b1',
  currencyCode: 'LKR',
  pricesIncludeTax: false,
  serviceChargeRate: '10',
  taxes: [
    {
      id: 'vat',
      name: 'VAT',
      rate: '18',
      isActive: true,
      sortOrder: 0,
      createdAt: '',
      updatedAt: '',
    },
  ],
  paymentMethods: [],
};

const haircut = {
  key: 'l1',
  type: 'SERVICE' as const,
  description: 'Haircut',
  unitPrice: '2500.00',
  quantity: 1,
  serviceId: 's1',
  employeeId: 'e1',
  discount: null,
};

describe('cart', () => {
  it('prices like the API: service charge, then VAT on price + service charge', () => {
    const pricing = priceCart({ ...EMPTY_CART, lines: [haircut] }, settings);
    expect(pricing.ok && pricing.result).toMatchObject({
      serviceChargeTotal: '250.00',
      taxTotal: '495.00',
      total: '3245.00',
    });
  });

  it('ignores a half-typed discount and reports an impossible one', () => {
    const typing: Cart = {
      ...EMPTY_CART,
      lines: [haircut],
      discount: { type: 'AMOUNT', value: '' },
    };
    expect(priceCart(typing, settings).ok).toBe(true);
    const tooMuch: Cart = {
      ...EMPTY_CART,
      lines: [haircut],
      discount: { type: 'AMOUNT', value: '5000' },
    };
    const pricing = priceCart(tooMuch, settings);
    expect(pricing.ok).toBe(false);
  });

  it('keeps gift vouchers out of service charge and tax', () => {
    const cart: Cart = {
      ...EMPTY_CART,
      lines: [
        {
          key: 'v',
          type: 'GIFT_VOUCHER',
          description: 'Gift voucher',
          unitPrice: '5000',
          quantity: 1,
          employeeId: null,
          discount: null,
          recipientName: 'Nadee',
        },
      ],
    };
    const pricing = priceCart(cart, settings);
    expect(pricing.ok && pricing.result.total).toBe('5000.00');
    expect(toCheckoutItems(cart)).toEqual([
      {
        type: 'GIFT_VOUCHER',
        description: 'Gift voucher',
        unitPrice: '5000',
        giftVoucher: { recipientName: 'Nadee', expiresOn: null },
      },
    ]);
  });

  it('sends appointment lines by line id and catalogue lines by service id (never a price)', () => {
    const items = toCheckoutItems({
      ...EMPTY_CART,
      lines: [{ ...haircut, appointmentLineId: 'al1' }, haircut],
    });
    expect(items[0]).toEqual({
      type: 'SERVICE',
      appointmentLineId: 'al1',
      employeeId: 'e1',
      quantity: 1,
    });
    expect(items[1]).toEqual({ type: 'SERVICE', serviceId: 's1', employeeId: 'e1', quantity: 1 });
  });

  it('adds up valid tips only', () => {
    expect(
      tipTotal({
        ...EMPTY_CART,
        tips: [
          { employeeId: 'e1', amount: '200' },
          { employeeId: 'e2', amount: '1.' },
        ],
      }),
    ).toBe('200.00');
  });
});
