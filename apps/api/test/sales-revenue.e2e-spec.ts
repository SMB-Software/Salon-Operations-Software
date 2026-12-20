/**
 * Phase 3 acceptance (docs/15-development-roadmap.md): checkout from an
 * appointment or a walk-in with taxes and service charge; split and partial
 * payments; void and refund; gift vouchers; the cash drawer; the daily sales
 * report. Invoice totals are reproducible from their stored lines, numbers
 * are gap-free per branch under concurrent checkouts, and issued invoices
 * cannot be edited (enforced by the database). Requires the test database.
 */
import { randomUUID } from 'node:crypto';
import { addDays, localDate, sumMoney, zonedTimeToUtc } from '@salon/shared';
import {
  addMember,
  API,
  bearer,
  type Business,
  createBusiness,
  createTestApp,
  dbEnabled,
  type Session,
  signUp,
  type TestApp,
  uniqueEmail,
} from './support/harness.js';

const TZ = 'Asia/Colombo';
const ALL_WEEK = [1, 2, 3, 4, 5, 6, 7];

interface Method {
  id: string;
  type: string;
}
interface InvoiceBody {
  id: string;
  number: string;
  status: string;
  total: string;
  balanceDue: string;
  items: {
    id: string;
    lineTotal: string;
    netAmount: string;
    serviceChargeAmount: string;
    taxAmount: string;
    giftVoucher: { code: string } | null;
  }[];
  payments: { kind: string; amount: string; methodType: string; changeAmount: string | null }[];
}

describe.skipIf(!dbEnabled)('sales & revenue (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let receptionist: Session;
  let accountant: Session;
  let haircut: { id: string };
  let nimal: { id: string };
  let customerId: string;
  let cash: Method;
  let card: Method;
  let voucherMethod: Method;
  let drawerId: string;

  const today = localDate(new Date(), TZ);
  const day = addDays(today, 7);
  const at = (hh: number, mm = 0) => zonedTimeToUtc(day, hh * 60 + mm, TZ).toISOString();
  const key = () => randomUUID();

  const checkout = (session: Session, body: object, idempotencyKey = key()) =>
    t.http
      .post(`${API}/sales/invoices`)
      .set(bearer(session))
      .set('Idempotency-Key', idempotencyKey)
      .send({ branchId: business.branchId, ...body });

  const custom = (unitPrice: string, extra: object = {}) => ({
    type: 'CUSTOM',
    description: 'Hair treatment',
    unitPrice,
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    const created = await createBusiness(
      t,
      await signUp(t, uniqueEmail('sales-owner')),
      'Sales Salon',
    );
    owner = created.session;
    business = created.business;
    receptionist = await addMember(t, owner, 'receptionist', 'Sanduni Reception');
    accountant = await addMember(t, owner, 'accountant', 'Ravi Accounts');

    await t.http
      .put(`${API}/branches/${business.branchId}/hours`)
      .set(bearer(owner))
      .send({
        hours: ALL_WEEK.map((weekday) => ({ weekday, openMinute: 540, closeMinute: 1140 })),
      })
      .expect(200);
    haircut = (
      await t.http
        .post(`${API}/services`)
        .set(bearer(owner))
        .send({ name: 'Haircut', durationMinutes: 30, price: '2500.00' })
        .expect(201)
    ).body.data;
    nimal = (
      await t.http
        .post(`${API}/employees`)
        .set(bearer(owner))
        .send({ fullName: 'Nimal Barber', branchId: business.branchId, serviceIds: [haircut.id] })
        .expect(201)
    ).body.data;
    await t.http
      .put(`${API}/employees/${nimal.id}/schedule`)
      .set(bearer(owner))
      .send({
        shifts: ALL_WEEK.map((weekday) => ({
          weekday,
          branchId: business.branchId,
          startMinute: 540,
          endMinute: 1080,
        })),
      })
      .expect(200);
    customerId = (
      await t.http
        .post(`${API}/customers`)
        .set(bearer(receptionist))
        .send({ fullName: 'Amaya Perera', phone: '0771234567' })
        .expect(201)
    ).body.data.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('settings', () => {
    it('sets service charge and VAT; the till reads them', async () => {
      await t.http
        .patch(`${API}/settings`)
        .set(bearer(owner))
        .send({ serviceChargeRate: '10', pricesIncludeTax: false })
        .expect(200);
      await t.http
        .post(`${API}/sales/tax-rates`)
        .set(bearer(receptionist))
        .send({ name: 'VAT', rate: '18' })
        .expect(403);
      await t.http
        .post(`${API}/sales/tax-rates`)
        .set(bearer(owner))
        .send({ name: 'VAT', rate: '180' })
        .expect(400);
      await t.http
        .post(`${API}/sales/tax-rates`)
        .set(bearer(owner))
        .send({ name: 'VAT', rate: '18' })
        .expect(201);

      const res = await t.http
        .get(`${API}/sales/checkout-settings`)
        .query({ branchId: business.branchId })
        .set(bearer(receptionist))
        .expect(200);
      expect(res.body.data).toMatchObject({
        currencyCode: 'LKR',
        pricesIncludeTax: false,
        serviceChargeRate: '10.0000',
        taxes: [{ name: 'VAT' }],
      });
      const methods = res.body.data.paymentMethods as Method[];
      cash = methods.find((m) => m.type === 'CASH')!;
      card = methods.find((m) => m.type === 'CARD')!;
      voucherMethod = methods.find((m) => m.type === 'GIFT_VOUCHER')!;
      expect(cash && card && voucherMethod).toBeTruthy();

      const taken = await t.http
        .post(`${API}/sales/payment-methods`)
        .set(bearer(owner))
        .send({ name: 'cash', type: 'OTHER' })
        .expect(409);
      expect(taken.body.error.details._reason).toEqual(['PAYMENT_METHOD_NAME_TAKEN']);
    });
  });

  describe('cash drawer', () => {
    it('refuses cash while the drawer is closed, then opens it once', async () => {
      const closed = await checkout(receptionist, {
        items: [custom('100')],
        payments: [{ methodId: cash.id, amount: '129.80' }],
      }).expect(422);
      expect(closed.body.error.details._reason).toEqual(['DRAWER_CLOSED']);

      const opened = await t.http
        .post(`${API}/sales/cash-drawer/sessions`)
        .set(bearer(receptionist))
        .send({ branchId: business.branchId, openingFloat: '5000' })
        .expect(201);
      drawerId = opened.body.data.id;
      expect(opened.body.data).toMatchObject({ status: 'OPEN', expectedCash: '5000.00' });

      const again = await t.http
        .post(`${API}/sales/cash-drawer/sessions`)
        .set(bearer(receptionist))
        .send({ branchId: business.branchId, openingFloat: '1000' })
        .expect(409);
      expect(again.body.error.details._reason).toEqual(['DRAWER_ALREADY_OPEN']);
    });
  });

  describe('checkout', () => {
    let appointmentId: string;
    let paid: InvoiceBody;

    it('checks out an appointment with service charge and VAT, paid in cash', async () => {
      const booked = await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          customerId,
          items: [{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(10) }],
        })
        .expect(201);
      appointmentId = booked.body.data.id;
      const lineId = booked.body.data.lines[0].id;

      const early = await checkout(receptionist, {
        appointmentId,
        items: [{ type: 'SERVICE', appointmentLineId: lineId }],
      }).expect(409);
      expect(early.body.error.details._reason).toEqual(['NOT_READY_FOR_CHECKOUT']);

      await t.http
        .post(`${API}/appointments/${appointmentId}/check-in`)
        .set(bearer(receptionist))
        .expect(200);
      const queue = await t.http
        .get(`${API}/sales/checkout-queue`)
        .query({ branchId: business.branchId, date: day })
        .set(bearer(receptionist))
        .expect(200);
      expect(queue.body.data).toEqual([
        expect.objectContaining({ appointmentId, total: '2500.00' }),
      ]);

      const res = await checkout(receptionist, {
        appointmentId,
        items: [{ type: 'SERVICE', appointmentLineId: lineId }],
        payments: [{ methodId: cash.id, amount: '3245.00', tenderedAmount: '5000' }],
        expectedTotal: '3245.00',
      }).expect(201);
      paid = res.body.data;
      // 2500 + 10% service charge (250) + 18% VAT on 2750 (495).
      expect(res.body.data).toMatchObject({
        status: 'PAID',
        subtotal: '2500.00',
        netTotal: '2500.00',
        serviceChargeTotal: '250.00',
        taxTotal: '495.00',
        total: '3245.00',
        balanceDue: '0.00',
        customer: { id: customerId },
        appointmentId,
        taxSummary: [{ name: 'VAT', rate: '18.0000', amount: '495.00' }],
      });
      expect(paid.number).toMatch(/-MAIN-000001$/);
      expect(paid.payments[0]).toMatchObject({ amount: '3245.00', changeAmount: '1755.00' });

      const appointment = await t.http
        .get(`${API}/appointments/${appointmentId}`)
        .set(bearer(receptionist))
        .expect(200);
      expect(appointment.body.data.status).toBe('COMPLETED');
      const after = await t.http
        .get(`${API}/sales/checkout-queue`)
        .query({ branchId: business.branchId, date: day })
        .set(bearer(receptionist))
        .expect(200);
      expect(after.body.data).toEqual([]);

      const twice = await checkout(receptionist, {
        appointmentId,
        items: [{ type: 'SERVICE', appointmentLineId: lineId }],
      }).expect(409);
      expect(twice.body.error.details._reason).toEqual(['APPOINTMENT_INVOICED']);
    });

    it('stores lines whose figures reproduce the invoice totals', async () => {
      const invoice = await t.owner.invoice.findUniqueOrThrow({
        where: { id: paid.id },
        include: { items: { include: { taxes: true } } },
      });
      const sum = (pick: (i: (typeof invoice.items)[number]) => { toFixed(n: number): string }) =>
        sumMoney(invoice.items.map((i) => pick(i).toFixed(2)));
      expect(sum((i) => i.netAmount)).toBe(invoice.netTotal.toFixed(2));
      expect(sum((i) => i.serviceChargeAmount)).toBe(invoice.serviceChargeTotal.toFixed(2));
      expect(sum((i) => i.taxAmount)).toBe(invoice.taxTotal.toFixed(2));
      expect(sum((i) => i.lineTotal)).toBe(invoice.total.toFixed(2));
      expect(sumMoney(invoice.items.flatMap((i) => i.taxes.map((x) => x.amount.toFixed(2))))).toBe(
        invoice.taxTotal.toFixed(2),
      );
    });

    it('prints a receipt with the business details', async () => {
      const res = await t.http
        .get(`${API}/sales/invoices/${paid.id}/receipt`)
        .set(bearer(receptionist))
        .expect(200);
      expect(res.body.data).toMatchObject({
        invoice: { id: paid.id },
        business: { name: 'Sales Salon' },
        branch: { code: 'MAIN' },
        timezone: TZ,
      });
    });

    it('requires an Idempotency-Key and replays a retried checkout', async () => {
      await t.http
        .post(`${API}/sales/invoices`)
        .set(bearer(receptionist))
        .send({ branchId: business.branchId, items: [custom('100')] })
        .expect(400);

      const k = key();
      const body = { items: [custom('100')], payments: [{ methodId: card.id, amount: '129.80' }] };
      const first = await checkout(receptionist, body, k).expect(201);
      const retry = await checkout(receptionist, body, k).expect(201);
      expect(retry.body.data.id).toBe(first.body.data.id);
      expect(retry.body.data.number).toBe(first.body.data.number);
      expect(await t.owner.payment.count({ where: { invoiceId: first.body.data.id } })).toBe(1);

      const reused = await checkout(receptionist, { items: [custom('200')] }, k).expect(422);
      expect(reused.body.error.details._reason).toEqual(['IDEMPOTENCY_KEY_REUSED']);
    });

    it('refuses a stale cart total and discounts without sales.discount', async () => {
      const stale = await checkout(receptionist, {
        items: [custom('100')],
        expectedTotal: '100.00',
      }).expect(409);
      expect(stale.body.error.details._reason).toEqual(['TOTAL_CHANGED']);

      await checkout(receptionist, {
        items: [custom('1000')],
        discount: { type: 'PERCENT', value: '10' },
      }).expect(403);

      const discounted = await checkout(owner, {
        items: [custom('1000')],
        discount: { type: 'PERCENT', value: '10' },
        discountReason: 'Loyal client',
        payments: [{ methodId: card.id, amount: '1168.20' }],
      }).expect(201);
      // 900 net + 90 SC + 178.20 VAT.
      expect(discounted.body.data).toMatchObject({
        discountTotal: '100.00',
        total: '1168.20',
        status: 'PAID',
      });
    });

    it('takes split and partial payments', async () => {
      // 1000 + 100 SC + 198 VAT = 1298.
      const res = await checkout(receptionist, {
        guestName: 'Walk-in guest',
        items: [custom('1000')],
        payments: [{ methodId: card.id, amount: '500' }],
      }).expect(201);
      const id = res.body.data.id;
      expect(res.body.data).toMatchObject({ status: 'ISSUED', balanceDue: '798.00' });

      const pay = (payments: object[]) =>
        t.http
          .post(`${API}/sales/invoices/${id}/payments`)
          .set(bearer(receptionist))
          .set('Idempotency-Key', key())
          .send({ payments });
      const over = await pay([
        { methodId: card.id, amount: '300' },
        { methodId: cash.id, amount: '500' },
      ]).expect(422);
      expect(over.body.error.details._reason).toEqual(['OVERPAYMENT']);

      const settled = await pay([
        { methodId: card.id, amount: '298' },
        { methodId: cash.id, amount: '500', tenderedAmount: '1000' },
      ]).expect(200);
      expect(settled.body.data).toMatchObject({ status: 'PAID', balanceDue: '0.00' });
      expect(settled.body.data.payments).toHaveLength(3);

      const closed = await pay([{ methodId: card.id, amount: '1' }]).expect(409);
      expect(closed.body.error.details._reason).toEqual(['INVOICE_NOT_OPEN']);
    });

    it('numbers invoices without gaps under concurrent checkouts', async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          checkout(receptionist, {
            items: [custom('100')],
            payments: [{ methodId: card.id, amount: '129.80' }],
          }),
        ),
      );
      expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));

      const rows = await t.owner.invoice.findMany({
        where: { tenantId: business.tenantId, branchId: business.branchId },
        select: { sequenceNumber: true },
        orderBy: { sequenceNumber: 'asc' },
      });
      expect(rows.map((r) => r.sequenceNumber)).toEqual(rows.map((_, i) => i + 1));
    });

    it('cannot edit an issued invoice, its lines or payments (database-enforced)', async () => {
      await expect(
        t.owner.$executeRaw`UPDATE invoices SET total = total + 1 WHERE id = ${paid.id}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner
          .$executeRaw`UPDATE invoice_items SET unit_price = 1 WHERE invoice_id = ${paid.id}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner.$executeRaw`UPDATE payments SET amount = 1 WHERE invoice_id = ${paid.id}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner
          .$executeRaw`UPDATE invoice_taxes SET amount = 0 WHERE invoice_id = ${paid.id}::uuid`,
      ).rejects.toThrow();
      const row = await t.owner.invoice.findUniqueOrThrow({ where: { id: paid.id } });
      expect(row.total.toFixed(2)).toBe('3245.00');
    });

    it('refunds part of a paid invoice with a credit note', async () => {
      const refund = (body: object) =>
        t.http
          .post(`${API}/sales/invoices/${paid.id}/refunds`)
          .set(bearer(owner))
          .set('Idempotency-Key', key())
          .send(body);
      const item = paid.items[0]!;

      await t.http
        .post(`${API}/sales/invoices/${paid.id}/refunds`)
        .set(bearer(receptionist))
        .set('Idempotency-Key', key())
        .send({
          reason: 'Unhappy',
          items: [{ invoiceItemId: item.id, amount: '1000' }],
          payments: [{ methodId: cash.id, amount: '1000' }],
        })
        .expect(403);
      const mismatch = await refund({
        reason: 'Unhappy',
        items: [{ invoiceItemId: item.id, amount: '1000' }],
        payments: [{ methodId: cash.id, amount: '900' }],
      }).expect(422);
      expect(mismatch.body.error.details._reason).toEqual(['REFUND_PAYMENTS_MISMATCH']);
      const tooMuch = await refund({
        reason: 'Unhappy',
        items: [{ invoiceItemId: item.id, amount: '4000' }],
        payments: [{ methodId: cash.id, amount: '4000' }],
      }).expect(422);
      expect(tooMuch.body.error.details._reason).toEqual(['REFUND_TOO_LARGE']);

      const res = await refund({
        reason: 'Fringe too short',
        items: [{ invoiceItemId: item.id, amount: '1000' }],
        payments: [{ methodId: cash.id, amount: '1000' }],
      }).expect(201);
      expect(res.body.data).toMatchObject({
        status: 'PAID',
        creditedTotal: '1000.00',
        amountRefunded: '1000.00',
        creditNotes: [
          expect.objectContaining({
            number: 'CN-MAIN-000001',
            total: '1000.00',
            taxTotal: '152.54',
          }),
        ],
      });
      expect(res.body.data.items[0].refundedAmount).toBe('1000.00');

      const voided = await t.http
        .post(`${API}/sales/invoices/${paid.id}/void`)
        .set(bearer(owner))
        .set('Idempotency-Key', key())
        .send({ reason: 'Mistake' })
        .expect(422);
      expect(voided.body.error.details._reason).toEqual(['HAS_REFUNDS']);
    });

    it('voids an invoice and reverses its payments (needs sales.void)', async () => {
      const sale = await checkout(receptionist, {
        items: [custom('500')],
        payments: [{ methodId: cash.id, amount: '649.00' }],
      }).expect(201);
      const id = sale.body.data.id;
      const voidIt = (session: Session) =>
        t.http
          .post(`${API}/sales/invoices/${id}/void`)
          .set(bearer(session))
          .set('Idempotency-Key', key())
          .send({ reason: 'Rang up the wrong client' });

      await voidIt(receptionist).expect(403);
      const res = await voidIt(owner).expect(200);
      expect(res.body.data).toMatchObject({
        status: 'VOID',
        voidReason: 'Rang up the wrong client',
        amountPaid: '649.00',
        amountRefunded: '649.00',
      });
      expect(res.body.data.payments.map((p: { kind: string }) => p.kind)).toEqual([
        'PAYMENT',
        'REFUND',
      ]);
      const again = await voidIt(owner).expect(409);
      expect(again.body.error.details._reason).toEqual(['INVOICE_NOT_OPEN']);
    });
  });

  describe('gift vouchers', () => {
    let code: string;

    it('sells a voucher that becomes usable once paid', async () => {
      const notDiscountable = await checkout(owner, {
        items: [
          { type: 'GIFT_VOUCHER', unitPrice: '5000', discount: { type: 'AMOUNT', value: '100' } },
        ],
      }).expect(422);
      expect(notDiscountable.body.error.details._reason).toEqual(['VOUCHER_NOT_DISCOUNTABLE']);

      const sold = await checkout(receptionist, {
        customerId,
        items: [
          { type: 'GIFT_VOUCHER', unitPrice: '5000', giftVoucher: { recipientName: 'Nadee' } },
        ],
        payments: [{ methodId: card.id, amount: '5000' }],
      }).expect(201);
      // A voucher is not revenue: no service charge or tax.
      expect(sold.body.data).toMatchObject({ total: '5000.00', taxTotal: '0.00', status: 'PAID' });
      code = sold.body.data.items[0].giftVoucher.code;
      expect(code).toMatch(/^[A-Z0-9]{12}$/);

      const lookup = await t.http
        .get(`${API}/sales/gift-vouchers/lookup`)
        .query({ code: code.toLowerCase() })
        .set(bearer(receptionist))
        .expect(200);
      expect(lookup.body.data).toMatchObject({
        status: 'ACTIVE',
        balance: '5000.00',
        recipientName: 'Nadee',
      });
    });

    it('pays with a voucher and refuses more than its balance', async () => {
      const low = await checkout(receptionist, {
        items: [custom('5000')],
        payments: [{ methodId: voucherMethod.id, amount: '6000', giftVoucherCode: code }],
      }).expect(422);
      expect(low.body.error.details._reason).toEqual(['VOUCHER_BALANCE_TOO_LOW']);

      await checkout(receptionist, {
        items: [custom('1000')],
        payments: [{ methodId: voucherMethod.id, amount: '1298', giftVoucherCode: code }],
      }).expect(201);
      const lookup = await t.http
        .get(`${API}/sales/gift-vouchers/lookup`)
        .query({ code })
        .set(bearer(receptionist))
        .expect(200);
      expect(lookup.body.data.balance).toBe('3702.00');
      expect(lookup.body.data.transactions.map((x: { type: string }) => x.type)).toEqual(
        expect.arrayContaining(['ISSUE', 'REDEEM']),
      );
    });
  });

  describe('day-end close', () => {
    it('counts the drawer against the expected cash', async () => {
      await t.http
        .post(`${API}/sales/cash-drawer/sessions/${drawerId}/movements`)
        .set(bearer(receptionist))
        .send({ type: 'PAY_OUT', amount: '200', reason: 'Milk and sugar' })
        .expect(201);
      const current = await t.http
        .get(`${API}/sales/cash-drawer/current`)
        .query({ branchId: business.branchId })
        .set(bearer(receptionist))
        .expect(200);
      const s = current.body.data;
      // Float 5000 + 3245 + 500 + 649 cash in; 1000 + 649 out; 200 paid out.
      expect(s).toMatchObject({
        cashReceived: '4394.00',
        cashRefunded: '1649.00',
        payOuts: '200.00',
        expectedCash: '7545.00',
      });

      const closed = await t.http
        .post(`${API}/sales/cash-drawer/sessions/${drawerId}/close`)
        .set(bearer(receptionist))
        .send({ countedCash: '7540' })
        .expect(200);
      expect(closed.body.data).toMatchObject({
        status: 'CLOSED',
        expectedCash: '7545.00',
        countedCash: '7540.00',
        difference: '-5.00',
      });
      const none = await t.http
        .get(`${API}/sales/cash-drawer/current`)
        .query({ branchId: business.branchId })
        .set(bearer(receptionist))
        .expect(200);
      expect(none.body.data).toBeNull();
    });
  });

  describe('daily sales report', () => {
    it('reconciles with the invoices and payments of the day', async () => {
      await t.http
        .get(`${API}/reports/daily-sales`)
        .query({ from: today, to: today })
        .set(bearer(receptionist))
        .expect(403);
      const tooLong = await t.http
        .get(`${API}/reports/daily-sales`)
        .query({ from: today, to: addDays(today, 40) })
        .set(bearer(accountant))
        .expect(422);
      expect(tooLong.body.error.details._reason).toEqual(['RANGE_TOO_LONG']);

      const res = await t.http
        .get(`${API}/reports/daily-sales`)
        .query({ branchId: business.branchId, from: today, to: today })
        .set(bearer(accountant))
        .expect(200);
      const report = res.body.data;
      const live = await t.owner.invoice.findMany({
        where: { tenantId: business.tenantId, status: { not: 'VOID' } },
      });
      const payments = await t.owner.payment.findMany({ where: { tenantId: business.tenantId } });
      const signed = payments.map((p) =>
        p.kind === 'PAYMENT' ? p.amount.toFixed(2) : `-${p.amount.toFixed(2)}`,
      );
      expect(report.days).toHaveLength(1);
      expect(report.totals).toMatchObject({
        invoiceCount: live.length,
        voidCount: 1,
        invoiced: sumMoney(live.map((i) => i.total.toFixed(2))),
        giftVouchersSold: '5000.00',
        refunds: '1000.00',
        collected: sumMoney(signed),
      });
      expect(
        sumMoney([
          report.totals.netSales,
          report.totals.serviceCharge,
          report.totals.tax,
          report.totals.giftVouchersSold,
        ]),
      ).toBe(report.totals.invoiced);
      expect(report.staff).toEqual([
        expect.objectContaining({ employeeId: nimal.id, services: 1, netSales: '2500.00' }),
      ]);
      expect(report.paymentMix.map((m: { methodType: string }) => m.methodType)).toEqual(
        expect.arrayContaining(['CASH', 'CARD', 'GIFT_VOUCHER']),
      );
    });
  });

  describe('tenant isolation', () => {
    it("hides one business's invoices from another", async () => {
      const other = await createBusiness(t, await signUp(t, uniqueEmail('rival')), 'Rival Salon');
      const [invoice] = await t.owner.invoice.findMany({
        where: { tenantId: business.tenantId },
        take: 1,
      });
      await t.http
        .get(`${API}/sales/invoices/${invoice!.id}`)
        .set(bearer(other.session))
        .expect(404);
      await t.http
        .get(`${API}/sales/invoices/${invoice!.id}/receipt`)
        .set(bearer(other.session))
        .expect(404);
      const list = await t.http.get(`${API}/sales/invoices`).set(bearer(other.session)).expect(200);
      expect(list.body.data).toEqual([]);
    });
  });
});
