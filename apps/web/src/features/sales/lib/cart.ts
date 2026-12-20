import {
  type CheckoutSettings,
  type Discount,
  type InvoiceItemType,
  isMoney,
  priceInvoice,
  PricingError,
  type PricingResult,
  sumMoney,
} from '@salon/shared';
import type { CheckoutItemInput } from '../api/use-sales';

/**
 * The till's cart. It lives in the browser only (no draft invoices): the
 * invoice is issued when the sale is charged. Totals come from the same
 * pricing engine the API uses, and the API re-prices on checkout
 * (`expectedTotal` catches any difference, e.g. a price change meanwhile).
 */
export interface CartLine {
  key: string;
  type: InvoiceItemType;
  description: string;
  unitPrice: string;
  quantity: number;
  serviceId?: string;
  appointmentLineId?: string;
  employeeId: string | null;
  discount: Discount | null;
  /** Gift voucher lines: who it is for, and when it expires. */
  recipientName?: string | null;
  expiresOn?: string | null;
}

export interface Cart {
  lines: CartLine[];
  discount: Discount | null;
  discountReason: string;
  tips: { employeeId: string; amount: string }[];
}

export const EMPTY_CART: Cart = { lines: [], discount: null, discountReason: '', tips: [] };

export type CartPricing =
  { ok: true; result: PricingResult } | { ok: false; message: string; result: null };

/** Prices the cart; a rule broken (e.g. a discount above the price) comes back as a message. */
export function priceCart(cart: Cart, settings: CheckoutSettings): CartPricing {
  try {
    const result = priceInvoice({
      pricesIncludeTax: settings.pricesIncludeTax,
      serviceChargeRate: settings.serviceChargeRate,
      taxes: settings.taxes.map((t) => ({ id: t.id, name: t.name, rate: t.rate })),
      lines: cart.lines.map((l) => ({
        type: l.type,
        quantity: String(l.quantity),
        unitPrice: l.unitPrice,
        discount: validDiscount(l.discount),
      })),
      invoiceDiscount: validDiscount(cart.discount),
    });
    return { ok: true, result };
  } catch (error) {
    if (error instanceof PricingError) return { ok: false, message: error.message, result: null };
    throw error;
  }
}

/** A half-typed discount ("", "1.") counts as none until it is a valid amount. */
function validDiscount(discount: Discount | null): Discount | null {
  if (!discount || !isMoney(discount.value) || Number(discount.value) === 0) return null;
  return discount;
}

export const tipTotal = (cart: Cart): string =>
  sumMoney(cart.tips.map((t) => t.amount).filter(isMoney));

/** The request body lines for POST /sales/invoices. */
export function toCheckoutItems(cart: Cart): CheckoutItemInput[] {
  return cart.lines.map((l) => {
    const discount = validDiscount(l.discount);
    switch (l.type) {
      case 'SERVICE':
        return {
          type: 'SERVICE',
          ...(l.appointmentLineId
            ? { appointmentLineId: l.appointmentLineId }
            : { serviceId: l.serviceId }),
          employeeId: l.employeeId,
          quantity: l.quantity,
          ...(discount ? { discount } : {}),
        };
      case 'CUSTOM':
        return {
          type: 'CUSTOM',
          description: l.description,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          employeeId: l.employeeId,
          ...(discount ? { discount } : {}),
        };
      case 'GIFT_VOUCHER':
        return {
          type: 'GIFT_VOUCHER',
          description: l.description,
          unitPrice: l.unitPrice,
          giftVoucher: { recipientName: l.recipientName ?? null, expiresOn: l.expiresOn ?? null },
        };
    }
  });
}

let counter = 0;
export const lineKey = (): string => `line-${Date.now().toString(36)}-${(counter += 1)}`;
