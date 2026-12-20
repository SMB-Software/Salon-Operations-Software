/**
 * Phase 5 acceptance (docs/15-development-roadmap.md): packages sold at the
 * till and redeemed at checkout as zero-priced service lines, memberships whose
 * discount the pricing engine applies, and loyalty points earned on paid sales
 * and spent as a payment method. Package balances always equal purchases minus
 * usages, and a client's points balance is derivable from the points ledger
 * (both enforced by the database). Requires the test database.
 */
import { randomUUID } from 'node:crypto';
import { localDate, membershipEndsOn, packageExpiresOn } from '@salon/shared';
import type { Response } from 'supertest';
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

interface Line {
  id: string;
  type: string;
  unitPrice: string;
  netAmount: string;
  memberDiscountAmount: string;
  employeeId: string | null;
  packageRedemption: { customerPackageId: string; packageName: string } | null;
  soldPackage: { id: string; name: string } | null;
  soldMembership: { id: string; planName: string } | null;
}
interface Invoice {
  id: string;
  number: string;
  status: string;
  total: string;
  balanceDue: string;
  items: Line[];
  membership: { id: string; planName: string; discountRate: string } | null;
  loyaltyPointsEarned: number;
  payments: { methodType: string; amount: string; loyaltyPoints: number | null }[];
}
interface Held {
  id: string;
  status: string;
  usable: boolean;
  purchasedOn: string;
  expiresOn: string | null;
  items: { id: string; serviceId: string; quantity: number; used: number }[];
}

describe.skipIf(!dbEnabled)('packages, memberships and loyalty (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let admin: Session;
  let accountant: Session;
  let receptionist: Session;
  let card: string;
  let haircut: string;
  let massage: string;
  let kamala: string;
  let amaya: string;
  let kasun: string;

  const today = localDate(new Date(), TZ);
  const key = () => randomUUID();
  const reason = (res: Response): string | undefined => res.body.error?.details?._reason?.[0];

  const checkout = (body: object, session: Session = receptionist) =>
    t.http
      .post(`${API}/sales/invoices`)
      .set(bearer(session))
      .set('Idempotency-Key', key())
      .send({ branchId: business.branchId, ...body });
  const pay = async (invoice: Invoice, payments?: object[]): Promise<Invoice> =>
    (
      await t.http
        .post(`${API}/sales/invoices/${invoice.id}/payments`)
        .set(bearer(receptionist))
        .set('Idempotency-Key', key())
        .send({ payments: payments ?? [{ methodId: card, amount: invoice.balanceDue }] })
        .expect(200)
    ).body.data;
  /** Checkout and settle by card. */
  const sell = async (customerId: string, items: object[]): Promise<Invoice> => {
    const issued = (await checkout({ customerId, items }).expect(201)).body.data as Invoice;
    return issued.status === 'PAID' ? issued : pay(issued);
  };
  const voidInvoice = (id: string) =>
    t.http
      .post(`${API}/sales/invoices/${id}/void`)
      .set(bearer(owner))
      .set('Idempotency-Key', key())
      .send({ reason: 'Rung up by mistake' });
  const refund = (invoice: Invoice, itemId: string, amount: string) =>
    t.http
      .post(`${API}/sales/invoices/${invoice.id}/refunds`)
      .set(bearer(owner))
      .set('Idempotency-Key', key())
      .send({
        reason: 'Client changed their mind',
        items: [{ invoiceItemId: itemId, amount }],
        payments: [{ methodId: card, amount }],
      });
  const holdings = async (customerId: string): Promise<Held[]> =>
    (
      await t.http
        .get(`${API}/customer-packages`)
        .query({ customerId })
        .set(bearer(receptionist))
        .expect(200)
    ).body.data;
  const holding = async (id: string) =>
    (await t.http.get(`${API}/customer-packages/${id}`).set(bearer(admin)).expect(200)).body.data;
  const account = async (customerId: string) =>
    (await t.http.get(`${API}/loyalty/customers/${customerId}`).set(bearer(accountant)).expect(200))
      .body.data as { balance: number; balanceValue: string; earned: number; redeemed: number };
  const newClient = async (fullName: string, phone: string) =>
    (
      await t.http
        .post(`${API}/customers`)
        .set(bearer(receptionist))
        .send({ fullName, phone })
        .expect(201)
    ).body.data.id as string;
  const service = (serviceId: string, extra: object = {}) => ({
    type: 'SERVICE',
    serviceId,
    employeeId: kamala,
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    const created = await createBusiness(
      t,
      await signUp(t, uniqueEmail('benefits-owner')),
      'Benefits Salon',
    );
    owner = created.session;
    business = created.business;
    admin = await addMember(t, owner, 'business-admin', 'Dilani Admin');
    accountant = await addMember(t, owner, 'accountant', 'Ravi Accounts');
    receptionist = await addMember(t, owner, 'receptionist', 'Sanduni Reception');

    const settings = await t.http
      .get(`${API}/sales/checkout-settings`)
      .query({ branchId: business.branchId })
      .set(bearer(receptionist))
      .expect(200);
    card = (settings.body.data.paymentMethods as { id: string; type: string }[]).find(
      (m) => m.type === 'CARD',
    )!.id;
    const newService = async (body: object) =>
      (await t.http.post(`${API}/services`).set(bearer(owner)).send(body).expect(201)).body.data
        .id as string;
    haircut = await newService({ name: 'Haircut', durationMinutes: 30, price: '2500.00' });
    massage = await newService({ name: 'Massage', durationMinutes: 60, price: '5000.00' });
    kamala = (
      await t.http
        .post(`${API}/employees`)
        .set(bearer(owner))
        .send({
          branchId: business.branchId,
          fullName: 'Kamala Therapist',
          serviceIds: [haircut, massage],
        })
        .expect(201)
    ).body.data.id;
    amaya = await newClient('Amaya Perera', '0771234567');
    kasun = await newClient('Kasun Silva', '0777654321');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('packages', () => {
    let fiveCuts: string;
    let soldOn: Invoice;
    let held: Held;
    let redemption: Invoice;

    it('keeps the catalogue to packages.manage; the till can read it', async () => {
      const body = {
        name: 'Five haircuts',
        price: '10000.00',
        validityDays: 30,
        services: [{ serviceId: haircut, quantity: 5 }],
      };
      await t.http.post(`${API}/packages`).set(bearer(receptionist)).send(body).expect(403);
      const created = await t.http.post(`${API}/packages`).set(bearer(admin)).send(body);
      expect(created.status).toBe(201);
      fiveCuts = created.body.data.id;
      expect(created.body.data.services).toMatchObject([{ serviceId: haircut, quantity: 5 }]);

      const taken = await t.http
        .post(`${API}/packages`)
        .set(bearer(admin))
        .send({ ...body, name: 'FIVE HAIRCUTS' })
        .expect(409);
      expect(reason(taken)).toBe('PACKAGE_NAME_TAKEN');
      const twice = await t.http
        .post(`${API}/packages`)
        .set(bearer(admin))
        .send({
          ...body,
          name: 'Twice',
          services: [
            { serviceId: haircut, quantity: 1 },
            { serviceId: haircut, quantity: 2 },
          ],
        })
        .expect(422);
      expect(reason(twice)).toBe('DUPLICATE_SERVICE');

      const listed = await t.http.get(`${API}/packages`).set(bearer(receptionist)).expect(200);
      expect(listed.body.data.map((p: { id: string }) => p.id)).toContain(fiveCuts);
    });

    it('sells a package only to a client, and activates it once paid', async () => {
      const anonymous = await checkout({
        guestName: 'Walk-in',
        items: [{ type: 'PACKAGE', packageId: fiveCuts }],
      }).expect(422);
      expect(reason(anonymous)).toBe('CLIENT_REQUIRED');

      const issued = (
        await checkout({
          customerId: amaya,
          items: [{ type: 'PACKAGE', packageId: fiveCuts }],
        }).expect(201)
      ).body.data as Invoice;
      expect(issued.total).toBe('10000.00');
      expect(issued.items[0]).toMatchObject({ type: 'PACKAGE', unitPrice: '10000.00' });
      expect(issued.items[0]!.soldPackage?.name).toBe('Five haircuts');

      const [pending] = await holdings(amaya);
      expect(pending).toMatchObject({ status: 'PENDING', usable: false });
      const early = await checkout({
        customerId: amaya,
        items: [service(haircut, { customerPackageItemId: pending!.items[0]!.id })],
      }).expect(422);
      expect(reason(early)).toBe('PACKAGE_NOT_ACTIVE');

      soldOn = await pay(issued);
      expect(soldOn.status).toBe('PAID');
      [held] = (await holdings(amaya)) as [Held];
      expect(held).toMatchObject({
        status: 'ACTIVE',
        usable: true,
        purchasedOn: today,
        expiresOn: packageExpiresOn(today, 30),
      });
      expect(held.items).toMatchObject([{ serviceId: haircut, quantity: 5, used: 0 }]);
    });

    it('redeems a session as a zero-priced service line that records who did the work', async () => {
      const item = held.items[0]!.id;
      redemption = (
        await checkout({
          customerId: amaya,
          items: [service(haircut, { customerPackageItemId: item })],
        }).expect(201)
      ).body.data;
      expect(redemption).toMatchObject({ status: 'PAID', total: '0.00' });
      expect(redemption.items[0]).toMatchObject({
        type: 'SERVICE',
        unitPrice: '0.00',
        netAmount: '0.00',
        employeeId: kamala,
        packageRedemption: { customerPackageId: held.id, packageName: 'Five haircuts' },
      });
      const detail = await holding(held.id);
      expect(detail.items[0].used).toBe(1);
      expect(detail.usages).toMatchObject([
        { type: 'REDEEM', quantity: 1, invoice: { id: redemption.id } },
      ]);
    });

    it('refuses sessions that do not fit: wrong service, discounted, or more than are left', async () => {
      const item = held.items[0]!.id;
      const wrong = await checkout({
        customerId: amaya,
        items: [service(massage, { customerPackageItemId: item })],
      }).expect(422);
      expect(reason(wrong)).toBe('PACKAGE_SERVICE_MISMATCH');

      const discounted = await checkout({
        customerId: amaya,
        items: [
          service(haircut, {
            customerPackageItemId: item,
            discount: { type: 'PERCENT', value: '10' },
          }),
        ],
      }).expect(422);
      expect(reason(discounted)).toBe('REDEMPTION_NOT_DISCOUNTABLE');

      // 4 left: two lines asking for 3 + 2 are checked together.
      const tooMany = await checkout({
        customerId: amaya,
        items: [
          service(haircut, { customerPackageItemId: item, quantity: 3 }),
          service(haircut, { customerPackageItemId: item, quantity: 2 }),
        ],
      }).expect(422);
      expect(reason(tooMany)).toBe('PACKAGE_SESSIONS_USED_UP');

      const someoneElse = await checkout({
        customerId: kasun,
        items: [service(haircut, { customerPackageItemId: item })],
      }).expect(422);
      expect(reason(someoneElse)).toBe('UNKNOWN_PACKAGE_SESSION');
      expect((await holding(held.id)).items[0].used).toBe(1);
    });

    it('never redeems more sessions than are left under concurrent checkouts', async () => {
      const item = held.items[0]!.id;
      const results = await Promise.all(
        [0, 1].map(() =>
          checkout({
            customerId: amaya,
            items: [service(haircut, { customerPackageItemId: item, quantity: 3 })],
          }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
      expect((await holding(held.id)).items[0].used).toBe(4);
    });

    it('gives sessions back when the redemption is voided, and refuses to void a used package', async () => {
      await voidInvoice(redemption.id).expect(200);
      const detail = await holding(held.id);
      expect(detail.items[0].used).toBe(3);
      expect(detail.usages.map((u: { type: string }) => u.type).sort()).toEqual([
        'REDEEM',
        'REDEEM',
        'RESTORE',
      ]);
      // Voiding again changes nothing (the invoice is already void).
      expect((await voidInvoice(redemption.id)).status).toBeGreaterThanOrEqual(400);
      expect((await holding(held.id)).items[0].used).toBe(3);

      const used = await voidInvoice(soldOn.id).expect(422);
      expect(reason(used)).toBe('PACKAGE_USED');
    });

    it('lets packages.manage change the expiry, and cancels a package whose sale is refunded', async () => {
      await t.http
        .patch(`${API}/customer-packages/${held.id}/expiry`)
        .set(bearer(receptionist))
        .send({ expiresOn: null, reason: 'Goodwill' })
        .expect(403);
      const extended = await t.http
        .patch(`${API}/customer-packages/${held.id}/expiry`)
        .set(bearer(admin))
        .send({ expiresOn: null, reason: 'Goodwill' })
        .expect(200);
      expect(extended.body.data).toMatchObject({ expiresOn: null, usable: true });

      const sale = await sell(kasun, [{ type: 'PACKAGE', packageId: fiveCuts }]);
      await refund(sale, sale.items[0]!.id, '10000.00').expect(201);
      const [cancelled] = await holdings(kasun);
      expect(cancelled).toMatchObject({ status: 'CANCELLED', usable: false });
    });

    it('keeps every balance equal to purchases minus usages, enforced by the database', async () => {
      const items = await t.owner.customerPackageItem.findMany({
        where: { tenantId: business.tenantId },
        include: { usages: true },
      });
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.used).toBe(item.usages.reduce((sum, u) => sum + u.quantity, 0));
        expect(item.quantity - item.used).toBeGreaterThanOrEqual(0);
      }
      const item = items.find((i) => i.used > 0)!;
      await expect(
        t.owner.customerPackageItem.update({ where: { id: item.id }, data: { used: 0 } }),
      ).rejects.toThrow();
      await expect(
        t.owner.packageUsage.updateMany({
          where: { customerPackageItemId: item.id },
          data: { quantity: 0 },
        }),
      ).rejects.toThrow();
    });
  });

  describe('memberships', () => {
    let gold: string;
    let membershipId: string;
    let endsOn: string;

    it('sells a plan and applies its discount to services through the pricing engine', async () => {
      await t.http
        .post(`${API}/membership-plans`)
        .set(bearer(receptionist))
        .send({ name: 'Gold', price: '6000.00', durationMonths: 12, discountRate: '10' })
        .expect(403);
      gold = (
        await t.http
          .post(`${API}/membership-plans`)
          .set(bearer(admin))
          .send({ name: 'Gold', price: '6000.00', durationMonths: 12, discountRate: '10' })
          .expect(201)
      ).body.data.id;

      // Bought in the same cart, the membership does not discount that cart.
      const sale = await sell(amaya, [
        { type: 'MEMBERSHIP', membershipPlanId: gold },
        service(haircut),
      ]);
      expect(sale.total).toBe('8500.00');
      expect(sale.membership).toBeNull();
      expect(sale.items[0]!.soldMembership?.planName).toBe('Gold');

      const current = await t.http
        .get(`${API}/customer-memberships`)
        .query({ customerId: amaya, current: true })
        .set(bearer(receptionist))
        .expect(200);
      expect(current.body.data).toHaveLength(1);
      endsOn = membershipEndsOn(today, 12);
      expect(current.body.data[0]).toMatchObject({
        planName: 'Gold',
        status: 'ACTIVE',
        startsOn: today,
        endsOn,
        current: true,
      });
      membershipId = current.body.data[0].id;

      const discounted = (
        await checkout({
          customerId: amaya,
          items: [
            service(massage),
            { type: 'CUSTOM', description: 'Shampoo', unitPrice: '1000.00' },
          ],
          expectedTotal: '5500.00',
        }).expect(201)
      ).body.data as Invoice;
      expect(discounted.items[0]!.memberDiscountAmount).toBe('500.00');
      expect(discounted.items[1]!.memberDiscountAmount).toBe('0.00');
      expect(discounted.membership).toMatchObject({ id: membershipId, planName: 'Gold' });
      await pay(discounted);

      const guest = (await checkout({ customerId: kasun, items: [service(massage)] }).expect(201))
        .body.data as Invoice;
      expect(guest.total).toBe('5000.00');
      expect(guest.membership).toBeNull();
      await pay(guest);
    });

    it('starts an early renewal the day after the current membership ends', async () => {
      await sell(amaya, [{ type: 'MEMBERSHIP', membershipPlanId: gold }]);
      const all = await t.http
        .get(`${API}/customer-memberships`)
        .query({ customerId: amaya })
        .set(bearer(receptionist))
        .expect(200);
      const renewal = (all.body.data as { id: string; startsOn: string }[]).find(
        (m) => m.id !== membershipId,
      )!;
      const next = new Date(`${endsOn}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      expect(renewal.startsOn).toBe(next.toISOString().slice(0, 10));
    });

    it('stops the discount once the membership is cancelled', async () => {
      const all = await t.http
        .get(`${API}/customer-memberships`)
        .query({ customerId: amaya })
        .set(bearer(admin))
        .expect(200);
      for (const m of all.body.data as { id: string }[]) {
        await t.http
          .post(`${API}/customer-memberships/${m.id}/cancel`)
          .set(bearer(admin))
          .send({ reason: 'Client moved away' })
          .expect(200);
      }
      const again = await t.http
        .post(`${API}/customer-memberships/${membershipId}/cancel`)
        .set(bearer(admin))
        .send({ reason: 'Again' })
        .expect(422);
      expect(reason(again)).toBe('MEMBERSHIP_NOT_ACTIVE');
      const full = (await checkout({ customerId: amaya, items: [service(massage)] }).expect(201))
        .body.data as Invoice;
      expect(full.total).toBe('5000.00');
      await pay(full);
    });
  });

  describe('loyalty', () => {
    let nadia: string;
    let points: string;
    let massageSale: Invoice;

    it('is off until loyalty.manage switches it on, which adds the points payment method', async () => {
      const program = await t.http
        .get(`${API}/loyalty/program`)
        .set(bearer(receptionist))
        .expect(200);
      expect(program.body.data.isEnabled).toBe(false);
      // Sales made while it was off earned nothing.
      expect((await account(kasun)).balance).toBe(0);

      const body = {
        isEnabled: true,
        name: 'Rewards',
        spendPerPoint: '100.00',
        pointValue: '1.00',
        minRedeemPoints: 10,
      };
      await t.http.put(`${API}/loyalty/program`).set(bearer(receptionist)).send(body).expect(403);
      await t.http.put(`${API}/loyalty/program`).set(bearer(admin)).send(body).expect(200);
      const settings = await t.http
        .get(`${API}/sales/checkout-settings`)
        .query({ branchId: business.branchId })
        .set(bearer(receptionist))
        .expect(200);
      points = (settings.body.data.paymentMethods as { id: string; type: string }[]).find(
        (m) => m.type === 'LOYALTY_POINTS',
      )!.id;
      expect(points).toBeDefined();
      // The method follows the programme: it is not switched by hand.
      const toggled = await t.http
        .patch(`${API}/sales/payment-methods/${points}`)
        .set(bearer(owner))
        .send({ isActive: false })
        .expect(422);
      expect(reason(toggled)).toBe('SYSTEM_METHOD');
    });

    it('earns points on paid sales', async () => {
      const cut = await sell(kasun, [service(haircut)]);
      expect(cut.loyaltyPointsEarned).toBe(25);
      massageSale = await sell(kasun, [service(massage)]);
      expect(massageSale.loyaltyPointsEarned).toBe(50);
      expect(await account(kasun)).toMatchObject({
        balance: 75,
        balanceValue: '75.00',
        earned: 75,
      });
    });

    it('spends points as a payment, in whole points and only those the client has', async () => {
      const issue = async () =>
        (await checkout({ customerId: kasun, items: [service(haircut)] }).expect(201)).body
          .data as Invoice;
      const payWith = (invoice: Invoice, payments: object[]) =>
        t.http
          .post(`${API}/sales/invoices/${invoice.id}/payments`)
          .set(bearer(receptionist))
          .set('Idempotency-Key', key())
          .send({ payments });

      const invoice = await issue();
      const partial = await payWith(invoice, [{ methodId: points, amount: '20.50' }]).expect(422);
      expect(reason(partial)).toBe('POINTS_NOT_WHOLE');
      const tooMany = await payWith(invoice, [{ methodId: points, amount: '100.00' }]).expect(422);
      expect(reason(tooMany)).toBe('NOT_ENOUGH_POINTS');

      const paid = (
        await payWith(invoice, [
          { methodId: points, amount: '20.00' },
          { methodId: card, amount: '2480.00' },
        ]).expect(200)
      ).body.data as Invoice;
      expect(paid.status).toBe('PAID');
      expect(paid.payments.find((p) => p.methodType === 'LOYALTY_POINTS')?.loyaltyPoints).toBe(20);
      // Points paid for part of it: the rest (2480) earns 24.
      expect(paid.loyaltyPointsEarned).toBe(24);
      expect((await account(kasun)).balance).toBe(75 - 20 + 24);

      // Voiding gives the points spent back and takes the points earned away.
      await voidInvoice(paid.id).expect(200);
      expect((await account(kasun)).balance).toBe(75);

      nadia = await newClient('Nadia Fernando', '0711111111');
      await t.http
        .post(`${API}/loyalty/customers/${nadia}/adjustments`)
        .set(bearer(admin))
        .send({ points: 5, reason: 'Welcome gift' })
        .expect(201);
      const small = (await checkout({ customerId: nadia, items: [service(haircut)] }).expect(201))
        .body.data as Invoice;
      const below = await payWith(small, [{ methodId: points, amount: '5.00' }]).expect(422);
      expect(reason(below)).toBe('BELOW_MINIMUM_POINTS');
    });

    it('takes back points in proportion to a partial refund', async () => {
      await refund(massageSale, massageSale.items[0]!.id, '2000.00').expect(201);
      // 50 earned on 5000; 3000 kept keeps 30.
      expect((await account(kasun)).balance).toBe(75 - 20);
    });

    it('lets loyalty.manage adjust points, never below zero', async () => {
      await t.http
        .post(`${API}/loyalty/customers/${kasun}/adjustments`)
        .set(bearer(receptionist))
        .send({ points: 10, reason: 'Nice' })
        .expect(403);
      await t.http
        .post(`${API}/loyalty/customers/${kasun}/adjustments`)
        .set(bearer(accountant))
        .send({ points: 10, reason: 'Nice' })
        .expect(403);
      await t.http
        .post(`${API}/loyalty/customers/${kasun}/adjustments`)
        .set(bearer(admin))
        .send({ points: 10, reason: 'Birthday' })
        .expect(201);
      const overdraw = await t.http
        .post(`${API}/loyalty/customers/${kasun}/adjustments`)
        .set(bearer(admin))
        .send({ points: -1000, reason: 'Oops' })
        .expect(422);
      expect(reason(overdraw)).toBe('NOT_ENOUGH_POINTS');
      expect((await account(kasun)).balance).toBe(65);
    });

    it('moves points with a merged duplicate profile', async () => {
      const duplicate = await newClient('Kasun S', '0779999999');
      await t.http
        .post(`${API}/loyalty/customers/${duplicate}/adjustments`)
        .set(bearer(admin))
        .send({ points: 7, reason: 'Old card' })
        .expect(201);
      await t.http
        .post(`${API}/customers/${kasun}/merge`)
        .set(bearer(owner))
        .send({ sourceId: duplicate })
        .expect(200);
      expect((await account(kasun)).balance).toBe(72);
      // The duplicate is hidden; its ledger nets to zero.
      const left = await t.owner.loyaltyTransaction.aggregate({
        where: { tenantId: business.tenantId, customerId: duplicate },
        _sum: { points: true },
      });
      expect(left._sum.points).toBe(0);
    });

    it('derives every balance from the ledger, which the database keeps append-only', async () => {
      const rows = await t.owner.loyaltyTransaction.findMany({
        where: { tenantId: business.tenantId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const byClient = new Map<string, number>();
      for (const row of rows) {
        const balance = (byClient.get(row.customerId) ?? 0) + row.points;
        byClient.set(row.customerId, balance);
        expect(row.balanceAfter).toBe(balance);
      }
      for (const customerId of [kasun, nadia]) {
        expect((await account(customerId)).balance).toBe(byClient.get(customerId));
      }
      await expect(
        t.owner.loyaltyTransaction.updateMany({
          where: { tenantId: business.tenantId },
          data: { points: 1000 },
        }),
      ).rejects.toThrow();
    });
  });

  it('keeps one business’s packages, plans and points out of another’s reach', async () => {
    const other = await createBusiness(t, await signUp(t, uniqueEmail('benefits-other')), 'Other');
    const [held] = await holdings(amaya);
    await t.http.get(`${API}/customer-packages/${held!.id}`).set(bearer(other.session)).expect(404);
    expect(
      (await t.http.get(`${API}/packages`).set(bearer(other.session)).expect(200)).body.data,
    ).toEqual([]);
    expect(
      (await t.http.get(`${API}/membership-plans`).set(bearer(other.session)).expect(200)).body
        .data,
    ).toEqual([]);
    await t.http.get(`${API}/loyalty/customers/${kasun}`).set(bearer(other.session)).expect(404);
  });
});
