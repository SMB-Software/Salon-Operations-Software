import type { CheckoutSettings } from '@salon/shared';
import { describe, expect, it } from 'vitest';
import {
  type Cart,
  EMPTY_CART,
  needsClient,
  payInstead,
  priceCart,
  sessionsInCart,
  tipTotal,
  toCheckoutItems,
  withSession,
} from './cart';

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

  it('sends retail products by product id with their quantity (never a price)', () => {
    const items = toCheckoutItems({
      ...EMPTY_CART,
      lines: [
        {
          key: 'p1',
          type: 'PRODUCT',
          description: 'Shampoo 250ml',
          unitPrice: '2400.00',
          quantity: 2,
          productId: 'prod-1',
          employeeId: null,
          discount: null,
        },
      ],
    });
    expect(items).toEqual([
      { type: 'PRODUCT', productId: 'prod-1', quantity: 2, employeeId: null },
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

describe('cart: packages, memberships and member discount (Phase 5)', () => {
  const plain = { ...settings, serviceChargeRate: null, taxes: [] };
  const goldPlan = {
    key: 'l2',
    type: 'MEMBERSHIP' as const,
    description: 'Gold membership',
    unitPrice: '6000.00',
    quantity: 1,
    membershipPlanId: 'plan1',
    employeeId: null,
    discount: null,
  };

  it('takes the member discount off services only', () => {
    const cart: Cart = { ...EMPTY_CART, lines: [haircut, goldPlan] };
    const pricing = priceCart(cart, plain, '10');
    expect(pricing.ok && pricing.result).toMatchObject({
      memberDiscountTotal: '250.00',
      total: '8250.00',
    });
    expect(priceCart(cart, plain).result?.total).toBe('8500.00');
  });

  it('pays a service with a package session, and can put the price back', () => {
    const session = { customerPackageItemId: 'cpi1', packageName: 'Five haircuts' };
    const used = withSession({ ...haircut, discount: { type: 'PERCENT', value: '10' } }, session);
    expect(used).toMatchObject({ unitPrice: '0.00', discount: null });
    const cart: Cart = { ...EMPTY_CART, lines: [used] };
    expect(priceCart(cart, plain, '10').result?.total).toBe('0.00');
    expect(sessionsInCart(cart, 'cpi1')).toBe(1);
    expect(needsClient(cart)).toBe(true);
    expect(toCheckoutItems(cart)).toEqual([
      {
        type: 'SERVICE',
        serviceId: 's1',
        employeeId: 'e1',
        quantity: 1,
        customerPackageItemId: 'cpi1',
      },
    ]);
    expect(payInstead(used)).toMatchObject({ unitPrice: '2500.00', session: null });
  });

  it('sends packages and memberships by catalogue id', () => {
    const cart: Cart = {
      ...EMPTY_CART,
      lines: [
        goldPlan,
        { ...goldPlan, key: 'l3', type: 'PACKAGE', membershipPlanId: undefined, packageId: 'p1' },
      ],
    };
    expect(toCheckoutItems(cart)).toEqual([
      { type: 'MEMBERSHIP', membershipPlanId: 'plan1' },
      { type: 'PACKAGE', packageId: 'p1' },
    ]);
    expect(needsClient({ ...EMPTY_CART, lines: [haircut] })).toBe(false);
  });
});
