import { PayHereGateway, TestPaymentGateway } from './payment-gateway.js';

const request = {
  orderId: 'ORDER-1',
  amount: '1500.00',
  currency: 'LKR',
  description: 'Deposit for Haircut',
  customer: {
    firstName: 'Amaya',
    lastName: 'Perera',
    email: 'amaya@example.com',
    phone: '+94771234501',
    address: '1 Galle Road',
    city: 'Colombo',
    country: 'Sri Lanka',
  },
  returnUrl: 'https://app.example/book/salon/booking?t=x',
  cancelUrl: 'https://app.example/book/salon/booking?t=x&cancelled=1',
  notifyUrl: 'https://api.example/api/v1/webhooks/payments/payhere',
};

describe('PayHereGateway', () => {
  const gateway = new PayHereGateway({
    merchantId: '1211149',
    merchantSecret: 'MySecret123',
    sandbox: true,
  });

  it('signs the checkout with the merchant secret (PayHere hash format)', () => {
    const checkout = gateway.checkout(request);
    expect(checkout.method).toBe('POST');
    expect(checkout.url).toBe('https://sandbox.payhere.lk/pay/checkout');
    expect(checkout.fields).toMatchObject({
      merchant_id: '1211149',
      order_id: 'ORDER-1',
      amount: '1500.00',
      currency: 'LKR',
      notify_url: request.notifyUrl,
      // UPPER(MD5(merchant_id + order_id + amount + currency + UPPER(MD5(secret))))
      hash: 'ED7BA27014D2732470D1962E92724937',
    });
    // The secret itself never leaves the server.
    expect(JSON.stringify(checkout)).not.toContain('MySecret123');
  });

  it('uses the live checkout outside the sandbox', () => {
    const live = new PayHereGateway({
      merchantId: '1',
      merchantSecret: 'secret-1',
      sandbox: false,
    });
    expect(live.checkout(request).url).toBe('https://www.payhere.lk/pay/checkout');
  });

  const notice = {
    merchant_id: '1211149',
    order_id: 'ORDER-1',
    payment_id: '320025071278',
    payhere_amount: '1500.00',
    payhere_currency: 'LKR',
    status_code: '2',
    md5sig: '3628977A30880F6F6C5F2B7EC69E75FE',
    status_message: 'Successfully completed the payment.',
  };

  it('accepts a correctly signed notice and reads its outcome', () => {
    expect(gateway.verifyNotice(notice)).toEqual({
      orderId: 'ORDER-1',
      outcome: 'PAID',
      amount: '1500.00',
      currency: 'LKR',
      providerPaymentId: '320025071278',
      message: 'Successfully completed the payment.',
    });
  });

  it('refuses notices that were tampered with or are for another merchant', () => {
    expect(gateway.verifyNotice({ ...notice, payhere_amount: '15.00' })).toBeNull();
    expect(gateway.verifyNotice({ ...notice, status_code: '0' })).toBeNull();
    expect(gateway.verifyNotice({ ...notice, merchant_id: '999' })).toBeNull();
    expect(gateway.verifyNotice({ ...notice, md5sig: undefined })).toBeNull();
  });

  it('maps PayHere status codes', () => {
    const outcome = (statusCode: string) =>
      gateway.verifyNotice({
        ...notice,
        status_code: statusCode,
        md5sig: gateway.noticeSignature({
          orderId: 'ORDER-1',
          amount: '1500.00',
          currency: 'LKR',
          statusCode,
        }),
      })?.outcome;
    expect(outcome('0')).toBe('PENDING');
    expect(outcome('-1')).toBe('CANCELLED');
    expect(outcome('-2')).toBe('FAILED');
    expect(outcome('-3')).toBe('CHARGED_BACK');
  });
});

describe('TestPaymentGateway', () => {
  const gateway = new TestPaymentGateway(Buffer.from('k'.repeat(32)), 'http://localhost:3000');

  it('opens the pretend checkout page with both outcomes signed', () => {
    const checkout = gateway.checkout(request);
    expect(checkout.method).toBe('GET');
    expect(checkout.url).toBe('http://localhost:3000/pay/test');
    expect(checkout.fields.paid).toBe(gateway.sign('ORDER-1', '1500.00', 'LKR', 'PAID'));
    expect(checkout.fields.failed).toBe(gateway.sign('ORDER-1', '1500.00', 'LKR', 'FAILED'));
  });

  it('accepts only the outcome its signature was made for', () => {
    const { fields } = gateway.checkout(request);
    const base = { orderId: 'ORDER-1', amount: '1500.00', currency: 'LKR' };
    expect(
      gateway.verifyNotice({ ...base, outcome: 'PAID', signature: fields.paid }),
    ).toMatchObject({ outcome: 'PAID' });
    expect(gateway.verifyNotice({ ...base, outcome: 'PAID', signature: fields.failed })).toBeNull();
    expect(
      gateway.verifyNotice({ ...base, amount: '1.00', outcome: 'PAID', signature: fields.paid }),
    ).toBeNull();
  });
});
