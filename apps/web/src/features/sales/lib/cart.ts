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
 * A client's current membership discount comes from the API and is priced
 * here the same way (services only).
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
  /** Package and membership sales: what is sold. */
  packageId?: string;
  membershipPlanId?: string;
  /** Retail product sales: the product (taken from the branch's stock). */
  productId?: string;
  /** A service paid with a session of the client's package (priced 0). */
  session?: CartSession | null;
}

export interface CartSession {
  customerPackageItemId: string;
  packageName: string;
  /** The price to go back to when the session is not used after all. */
  listPrice: string;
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
export function priceCart(
  cart: Cart,
  settings: CheckoutSettings,
  memberDiscountRate: string | null = null,
): CartPricing {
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
      memberDiscountRate,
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
          ...(l.session
            ? { customerPackageItemId: l.session.customerPackageItemId }
            : discount
              ? { discount }
              : {}),
        };
      case 'PACKAGE':
        return { type: 'PACKAGE', packageId: l.packageId, ...(discount ? { discount } : {}) };
      case 'MEMBERSHIP':
        return {
          type: 'MEMBERSHIP',
          membershipPlanId: l.membershipPlanId,
          ...(discount ? { discount } : {}),
        };
      case 'PRODUCT':
        return {
          type: 'PRODUCT',
          productId: l.productId,
          quantity: l.quantity,
          employeeId: l.employeeId,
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

/** Lines that only a client can buy or use (packages, memberships, package sessions). */
export const needsClient = (cart: Cart): boolean =>
  cart.lines.some((l) => l.type === 'PACKAGE' || l.type === 'MEMBERSHIP' || l.session);

/** Sessions of a package item already used by the cart. */
export const sessionsInCart = (cart: Cart, customerPackageItemId: string): number =>
  cart.lines
    .filter((l) => l.session?.customerPackageItemId === customerPackageItemId)
    .reduce((sum, l) => sum + l.quantity, 0);

/** Pays a service line with a package session: priced 0, no discount. */
export function withSession(line: CartLine, session: Omit<CartSession, 'listPrice'>): CartLine {
  return {
    ...line,
    unitPrice: '0.00',
    discount: null,
    session: { ...session, listPrice: line.session?.listPrice ?? line.unitPrice },
  };
}

/** Puts a line paid with a session back to its price. */
export function payInstead(line: CartLine): CartLine {
  if (!line.session) return line;
  return { ...line, unitPrice: line.session.listPrice, session: null };
}

let counter = 0;
export const lineKey = (): string => `line-${Date.now().toString(36)}-${(counter += 1)}`;
