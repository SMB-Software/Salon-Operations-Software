import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { HostedCheckout } from '@salon/shared';

/**
 * The payment provider port (Phase 9): deposits are paid on the provider's
 * own page (hosted checkout), so card details never reach this platform. The
 * provider then tells us the outcome in a signed server-to-server notice; the
 * browser's return to our page proves nothing and changes nothing.
 */
export interface CheckoutRequest {
  /** Our deposit id: the provider echoes it in its notice. */
  orderId: string;
  /** "1500.00" */
  amount: string;
  currency: string;
  description: string;
  customer: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: string;
    city: string;
    country: string;
  };
  /** Where the client's browser goes after paying, and after giving up. */
  returnUrl: string;
  cancelUrl: string;
  /** Where the provider posts its notice. */
  notifyUrl: string;
}

export type PaymentOutcome = 'PAID' | 'PENDING' | 'FAILED' | 'CANCELLED' | 'CHARGED_BACK';

export interface PaymentNotice {
  orderId: string;
  outcome: PaymentOutcome;
  amount: string;
  currency: string;
  providerPaymentId: string | null;
  message: string | null;
}

export interface PaymentGateway {
  /** Stored on each deposit; part of the webhook path. */
  readonly name: string;
  checkout(request: CheckoutRequest): HostedCheckout;
  /** The notice in `fields` if its signature is valid, else null. */
  verifyNotice(fields: Record<string, unknown>): PaymentNotice | null;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// -----------------------------------------------------------------------------
// PayHere (Sri Lanka): https://support.payhere.lk/api-&-mobile-sdk/checkout-api
// -----------------------------------------------------------------------------

const md5Upper = (value: string) => createHash('md5').update(value).digest('hex').toUpperCase();

/** PayHere's status_code → outcome. */
const PAYHERE_STATUS: Record<string, PaymentOutcome> = {
  '2': 'PAID',
  '0': 'PENDING',
  '-1': 'CANCELLED',
  '-2': 'FAILED',
  '-3': 'CHARGED_BACK',
};

export class PayHereGateway implements PaymentGateway {
  readonly name = 'payhere';

  constructor(
    private readonly options: { merchantId: string; merchantSecret: string; sandbox: boolean },
  ) {}

  /**
   * The checkout form, posted by the client's browser. `hash` signs the
   * merchant, order, amount and currency with the merchant secret, so the
   * amount can't be changed on the way.
   */
  checkout(request: CheckoutRequest): HostedCheckout {
    const { merchantId } = this.options;
    return {
      method: 'POST',
      url: this.options.sandbox
        ? 'https://sandbox.payhere.lk/pay/checkout'
        : 'https://www.payhere.lk/pay/checkout',
      fields: {
        merchant_id: merchantId,
        return_url: request.returnUrl,
        cancel_url: request.cancelUrl,
        notify_url: request.notifyUrl,
        order_id: request.orderId,
        items: request.description.slice(0, 100),
        currency: request.currency,
        amount: request.amount,
        first_name: request.customer.firstName,
        last_name: request.customer.lastName,
        email: request.customer.email,
        phone: request.customer.phone,
        address: request.customer.address,
        city: request.customer.city,
        country: request.customer.country,
        hash: this.checkoutHash(request.orderId, request.amount, request.currency),
      },
    };
  }

  checkoutHash(orderId: string, amount: string, currency: string): string {
    return md5Upper(
      `${this.options.merchantId}${orderId}${amount}${currency}${md5Upper(this.options.merchantSecret)}`,
    );
  }

  /** `md5sig` signs the merchant, order, amount, currency and status with the secret. */
  noticeSignature(fields: {
    orderId: string;
    amount: string;
    currency: string;
    statusCode: string;
  }): string {
    return md5Upper(
      `${this.options.merchantId}${fields.orderId}${fields.amount}${fields.currency}${fields.statusCode}${md5Upper(this.options.merchantSecret)}`,
    );
  }

  verifyNotice(fields: Record<string, unknown>): PaymentNotice | null {
    const orderId = text(fields.order_id);
    const amount = text(fields.payhere_amount);
    const currency = text(fields.payhere_currency);
    const statusCode = text(fields.status_code);
    const signature = text(fields.md5sig).toUpperCase();
    if (!orderId || !amount || !currency || !statusCode || !signature) return null;
    if (text(fields.merchant_id) !== this.options.merchantId) return null;
    const expected = this.noticeSignature({ orderId, amount, currency, statusCode });
    if (!sameText(signature, expected)) return null;
    return {
      orderId,
      outcome: PAYHERE_STATUS[statusCode] ?? 'FAILED',
      amount,
      currency,
      providerPaymentId: text(fields.payment_id) || null,
      message: text(fields.status_message) || null,
    };
  }
}

// -----------------------------------------------------------------------------
// Test: a pretend checkout page in the web app (development and e2e only;
// refused in production by the env schema).
// -----------------------------------------------------------------------------

export class TestPaymentGateway implements PaymentGateway {
  readonly name = 'test';

  constructor(
    private readonly key: Buffer,
    private readonly webAppUrl: string,
  ) {}

  /**
   * Opens /pay/test in the web app with the order and two pre-signed
   * outcomes (paid, declined), so the page can report either without
   * holding a secret.
   */
  checkout(request: CheckoutRequest): HostedCheckout {
    const sign = (outcome: PaymentOutcome) =>
      this.sign(request.orderId, request.amount, request.currency, outcome);
    return {
      method: 'GET',
      url: new URL('/pay/test', this.webAppUrl).toString(),
      fields: {
        orderId: request.orderId,
        amount: request.amount,
        currency: request.currency,
        description: request.description,
        returnUrl: request.returnUrl,
        cancelUrl: request.cancelUrl,
        paid: sign('PAID'),
        failed: sign('FAILED'),
      },
    };
  }

  sign(orderId: string, amount: string, currency: string, outcome: PaymentOutcome): string {
    return createHmac('sha256', this.key)
      .update(`test-payment.v1|${orderId}|${amount}|${currency}|${outcome}`)
      .digest('base64url');
  }

  verifyNotice(fields: Record<string, unknown>): PaymentNotice | null {
    const orderId = text(fields.orderId);
    const amount = text(fields.amount);
    const currency = text(fields.currency);
    const outcome = text(fields.outcome);
    if (outcome !== 'PAID' && outcome !== 'FAILED') return null;
    if (!sameText(text(fields.signature), this.sign(orderId, amount, currency, outcome))) {
      return null;
    }
    return {
      orderId,
      outcome,
      amount,
      currency,
      providerPaymentId: `test-${orderId.slice(0, 8)}`,
      message: null,
    };
  }
}

/** No provider configured: deposits can't be switched on. */
export class NoPaymentGateway implements PaymentGateway {
  readonly name = 'none';

  checkout(): HostedCheckout {
    throw new Error('No payment provider is configured');
  }

  verifyNotice(): PaymentNotice | null {
    return null;
  }
}
