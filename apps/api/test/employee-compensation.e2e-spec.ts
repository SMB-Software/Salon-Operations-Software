/**
 * Phase 4 acceptance (docs/15-development-roadmap.md): commission rules
 * (service / category / employee, fixed / percent, tiers), commissions earned
 * on payment and reversed on refund or void, staff statements, and the
 * payroll run → review → approve → lock flow with configurable statutory
 * contributions and advances. Changing a rule never alters past commissions,
 * a locked payroll is immutable (enforced by the database), and commission
 * totals reconcile with sales. Requires the test database.
 */
import { randomUUID } from 'node:crypto';
import { localDate, sumMoney } from '@salon/shared';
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

interface Entry {
  id: string;
  kind: string;
  amount: string;
  baseAmount: string;
  description: string;
  reversesId: string | null;
  settledPayrollId: string | null;
  invoice: { id: string; number: string } | null;
  rule: {
    name: string | null;
    rate: string | null;
    fixedAmount: string | null;
    tiered: boolean;
  } | null;
}
interface Item {
  id: string;
  type: string;
  category: string;
  name: string;
  amount: string;
  isManual: boolean;
}
interface PayrollBody {
  id: string;
  employeeId: string;
  basicSalary: string;
  commissionTotal: string;
  tipTotal: string;
  grossPay: string;
  totalDeductions: string;
  employerContributions: string;
  netPay: string;
  items: Item[];
}
interface Invoice {
  id: string;
  number: string;
  total: string;
  balanceDue: string;
  status: string;
  items: { id: string; netAmount: string }[];
}

describe.skipIf(!dbEnabled)('employee compensation (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let admin: Session;
  let accountant: Session;
  let receptionist: Session;
  let stylist: Session;
  let card: string;
  let haircut: string;
  let colour: string;
  let massage: string;
  let nimal: string; // linked to `stylist`
  let kamala: string;
  let hairRule: string;
  let saleA: Invoice;
  let saleB: Invoice;

  const today = localDate(new Date(), TZ);
  const month = today.slice(0, 7);
  const nextMonth = (() => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  })();
  const key = () => randomUUID();
  const range = { from: today, to: today };

  /** Checkout (without payment) and settle the balance by card. */
  async function sell(items: object[], tips: object[] = []): Promise<Invoice> {
    const issued = await t.http
      .post(`${API}/sales/invoices`)
      .set(bearer(receptionist))
      .set('Idempotency-Key', key())
      .send({ branchId: business.branchId, items, tips })
      .expect(201);
    const paid = await t.http
      .post(`${API}/sales/invoices/${issued.body.data.id}/payments`)
      .set(bearer(receptionist))
      .set('Idempotency-Key', key())
      .send({ payments: [{ methodId: card, amount: issued.body.data.balanceDue }] })
      .expect(200);
    expect(paid.body.data.status).toBe('PAID');
    return paid.body.data;
  }
  const service = (serviceId: string, employeeId: string) => ({
    type: 'SERVICE',
    serviceId,
    employeeId,
  });
  const refund = (invoice: Invoice, itemId: string, amount: string) =>
    t.http
      .post(`${API}/sales/invoices/${invoice.id}/refunds`)
      .set(bearer(owner))
      .set('Idempotency-Key', key())
      .send({
        reason: 'Client unhappy',
        items: [{ invoiceItemId: itemId, amount }],
        payments: [{ methodId: card, amount }],
      })
      .expect(201);
  const statement = (session: Session, query: object = {}) =>
    t.http
      .get(`${API}/commissions/statement`)
      .query({ ...range, ...query })
      .set(bearer(session));
  const entriesFor = async (employeeId: string): Promise<Entry[]> =>
    (await statement(owner, { employeeId }).expect(200)).body.data.entries;

  beforeAll(async () => {
    t = await createTestApp();
    const created = await createBusiness(
      t,
      await signUp(t, uniqueEmail('pay-owner')),
      'Payroll Salon',
    );
    owner = created.session;
    business = created.business;
    admin = await addMember(t, owner, 'business-admin', 'Dilani Admin');
    accountant = await addMember(t, owner, 'accountant', 'Ravi Accounts');
    receptionist = await addMember(t, owner, 'receptionist', 'Sanduni Reception');
    stylist = await addMember(t, owner, 'beautician', 'Nimal Stylist');

    const settings = await t.http
      .get(`${API}/sales/checkout-settings`)
      .query({ branchId: business.branchId })
      .set(bearer(receptionist))
      .expect(200);
    card = (settings.body.data.paymentMethods as { id: string; type: string }[]).find(
      (m) => m.type === 'CARD',
    )!.id;

    const hair = (
      await t.http
        .post(`${API}/service-categories`)
        .set(bearer(owner))
        .send({ name: 'Hair' })
        .expect(201)
    ).body.data.id;
    const newService = async (body: object) =>
      (await t.http.post(`${API}/services`).set(bearer(owner)).send(body).expect(201)).body.data
        .id as string;
    haircut = await newService({
      name: 'Haircut',
      durationMinutes: 30,
      price: '2500.00',
      categoryId: hair,
    });
    colour = await newService({
      name: 'Colour',
      durationMinutes: 90,
      price: '10000.00',
      categoryId: hair,
    });
    massage = await newService({ name: 'Massage', durationMinutes: 60, price: '5000.00' });
    const newEmployee = async (body: object) =>
      (
        await t.http
          .post(`${API}/employees`)
          .set(bearer(owner))
          .send({ branchId: business.branchId, serviceIds: [haircut, colour, massage], ...body })
          .expect(201)
      ).body.data.id as string;
    nimal = await newEmployee({ fullName: 'Nimal Stylist', userId: stylist.userId });
    kamala = await newEmployee({ fullName: 'Kamala Therapist' });
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('commission rules', () => {
    const rules = (session: Session) =>
      t.http.post(`${API}/commissions/rules`).set(bearer(session));

    it('needs commissions.manage to write and commissions.view to read', async () => {
      await rules(receptionist)
        .send({ name: 'Everything', itemType: 'SERVICE', calcType: 'PERCENT', rate: '10' })
        .expect(403);
      await t.http.get(`${API}/commissions/rules`).set(bearer(stylist)).expect(403);
      await t.http.get(`${API}/commissions/rules`).set(bearer(accountant)).expect(200);
    });

    it('validates targets, rates and tiers', async () => {
      const reason = async (body: object, status = 422) =>
        (await rules(owner).send(body).expect(status)).body.error.details._reason;
      expect(
        await reason({
          name: 'Two targets',
          itemType: 'SERVICE',
          serviceId: haircut,
          categoryId: randomUUID(),
          calcType: 'PERCENT',
          rate: '10',
        }),
      ).toEqual(['ONE_TARGET']);
      expect(await reason({ name: 'No rate', itemType: 'SERVICE', calcType: 'PERCENT' })).toEqual([
        'RATE_REQUIRED',
      ]);
      expect(
        await reason({
          name: 'Custom target',
          itemType: 'CUSTOM',
          serviceId: haircut,
          calcType: 'PERCENT',
          rate: '5',
        }),
      ).toEqual(['TARGET_NOT_FOR_CUSTOM']);
      await rules(owner)
        .send({ name: 'Too high', itemType: 'SERVICE', calcType: 'PERCENT', rate: '150' })
        .expect(400);
    });

    it('creates service, category, employee and retail rules (one active per target)', async () => {
      await rules(owner)
        .send({ name: 'All services', itemType: 'SERVICE', calcType: 'PERCENT', rate: '10' })
        .expect(201);
      const hair = await rules(admin)
        .send({
          name: 'Hair',
          itemType: 'SERVICE',
          categoryId: (await t.owner.service.findUniqueOrThrow({ where: { id: haircut } }))
            .categoryId,
          calcType: 'PERCENT',
          rate: '15',
        })
        .expect(201);
      hairRule = hair.body.data.id;
      expect(hair.body.data).toMatchObject({ rate: '15.0000', specificity: 1 });
      const fixed = await rules(owner)
        .send({
          name: 'Nimal colour',
          itemType: 'SERVICE',
          employeeId: nimal,
          serviceId: colour,
          calcType: 'FIXED',
          fixedAmount: '500',
        })
        .expect(201);
      expect(fixed.body.data).toMatchObject({
        fixedAmount: '500.00',
        specificity: 6,
        employee: { id: nimal },
        service: { id: colour },
      });
      await rules(owner)
        .send({ name: 'Retail', itemType: 'CUSTOM', calcType: 'PERCENT', rate: '5' })
        .expect(201);

      const taken = await rules(owner)
        .send({ name: 'Services again', itemType: 'SERVICE', calcType: 'PERCENT', rate: '12' })
        .expect(409);
      expect(taken.body.error.details._reason).toEqual(['RULE_EXISTS']);

      const list = await t.http.get(`${API}/commissions/rules`).set(bearer(owner)).expect(200);
      expect(list.body.data).toHaveLength(4);
    });
  });

  describe('commissions', () => {
    it('earns commissions and tips when an invoice is paid, by the most specific rule', async () => {
      saleA = await sell(
        [service(haircut, nimal), service(colour, nimal), service(massage, kamala)],
        [{ employeeId: nimal, amount: '300' }],
      );
      // Tips are taken on top of the invoice total.
      expect(saleA.total).toBe('17500.00');

      const entries = await entriesFor(nimal);
      expect(entries.map((e) => [e.kind, e.amount, e.baseAmount, e.rule?.name ?? null])).toEqual([
        ['COMMISSION', '375.00', '2500.00', 'Hair'],
        ['COMMISSION', '500.00', '10000.00', 'Nimal colour'],
        ['TIP', '300.00', '0.00', null],
      ]);
      expect(entries[0]!.invoice).toEqual({ id: saleA.id, number: saleA.number });
      expect((await entriesFor(kamala)).map((e) => [e.amount, e.rule?.name])).toEqual([
        ['500.00', 'All services'],
      ]);
    });

    it('earns nothing on an unpaid invoice', async () => {
      const issued = await t.http
        .post(`${API}/sales/invoices`)
        .set(bearer(receptionist))
        .set('Idempotency-Key', key())
        .send({ branchId: business.branchId, items: [service(haircut, kamala)] })
        .expect(201);
      expect(await t.owner.commission.count({ where: { invoiceId: issued.body.data.id } })).toBe(0);
      await t.http
        .post(`${API}/sales/invoices/${issued.body.data.id}/void`)
        .set(bearer(owner))
        .set('Idempotency-Key', key())
        .send({ reason: 'Never paid' })
        .expect(200);
      expect(await t.owner.commission.count({ where: { invoiceId: issued.body.data.id } })).toBe(0);
    });

    it('never rewrites past commissions when a rule changes', async () => {
      await t.http
        .patch(`${API}/commissions/rules/${hairRule}`)
        .set(bearer(owner))
        .send({ rate: '20' })
        .expect(200);
      saleB = await sell([service(haircut, nimal)]);

      const haircuts = (await entriesFor(nimal)).filter((e) => e.baseAmount === '2500.00');
      expect(haircuts.map((e) => [e.amount, e.rule?.rate])).toEqual([
        ['375.00', '15.0000'],
        ['500.00', '20.0000'],
      ]);
    });

    it('takes back commission in proportion to a refund', async () => {
      await refund(saleB, saleB.items[0]!.id, '1000');
      const reversal = (await entriesFor(nimal)).at(-1)!;
      expect(reversal).toMatchObject({
        kind: 'COMMISSION',
        amount: '-200.00',
        baseAmount: '-1000.00',
        description: expect.stringMatching(/^Refund CN-/),
      });
      expect(reversal.reversesId).toBeTruthy();
    });

    it('takes back all of it when an invoice is voided', async () => {
      const sale = await sell([service(massage, kamala)]);
      await t.http
        .post(`${API}/sales/invoices/${sale.id}/void`)
        .set(bearer(owner))
        .set('Idempotency-Key', key())
        .send({ reason: 'Rang up the wrong client' })
        .expect(200);
      const forSale = (await entriesFor(kamala)).filter((e) => e.invoice?.id === sale.id);
      expect(forSale.map((e) => e.amount)).toEqual(['500.00', '-500.00']);
    });

    it('applies tiers progressively on month-to-date sales', async () => {
      await t.http
        .post(`${API}/commissions/rules`)
        .set(bearer(owner))
        .send({
          name: 'Kamala tiers',
          itemType: 'SERVICE',
          employeeId: kamala,
          calcType: 'PERCENT',
          rate: '10',
          tiers: [{ fromAmount: '8000', rate: '20' }],
        })
        .expect(201);
      // 5,000 sold already this month: 3,000 more at 10%, then 2,000 at 20%.
      await sell([service(massage, kamala)]);
      expect((await entriesFor(kamala)).at(-1)).toMatchObject({
        amount: '700.00',
        baseAmount: '5000.00',
        rule: { name: 'Kamala tiers', rate: '14.0000', tiered: true },
      });
    });

    it('earns on retail (custom) lines with the custom rule', async () => {
      await sell([
        { type: 'CUSTOM', description: 'Hair serum', unitPrice: '1000', employeeId: nimal },
      ]);
      expect((await entriesFor(nimal)).at(-1)).toMatchObject({
        amount: '50.00',
        rule: { name: 'Retail' },
      });
    });

    it('records manual adjustments with a reason (commissions.manage)', async () => {
      const body = { employeeId: kamala, amount: '-100.00', reason: 'Broken product' };
      await t.http
        .post(`${API}/commissions/adjustments`)
        .set(bearer(receptionist))
        .send(body)
        .expect(403);
      await t.http
        .post(`${API}/commissions/adjustments`)
        .set(bearer(owner))
        .send({ ...body, amount: '0' })
        .expect(400);
      const res = await t.http
        .post(`${API}/commissions/adjustments`)
        .set(bearer(owner))
        .send(body)
        .expect(201);
      expect(res.body.data).toMatchObject({ kind: 'ADJUSTMENT', amount: '-100.00' });
      expect(
        await t.owner.auditLog.count({
          where: { tenantId: business.tenantId, action: 'commission.adjusted' },
        }),
      ).toBe(1);
    });

    it('shows staff their own statement only', async () => {
      const own = await statement(stylist).expect(200);
      expect(own.body.data).toMatchObject({
        employee: { id: nimal },
        currencyCode: 'LKR',
        totals: {
          sales: '15000.00',
          commission: '1225.00',
          tips: '300.00',
          adjustments: '0.00',
          total: '1525.00',
        },
        unsettled: '1525.00',
      });
      await statement(stylist, { employeeId: kamala }).expect(403);
      const noProfile = await statement(receptionist).expect(422);
      expect(noProfile.body.error.details._reason).toEqual(['NO_STAFF_PROFILE']);
      const tooLong = await statement(accountant, {
        employeeId: kamala,
        from: '2026-01-01',
        to: '2026-03-01',
      }).expect(422);
      expect(tooLong.body.error.details._reason).toEqual(['RANGE_TOO_LONG']);

      const other = await statement(accountant, { employeeId: kamala }).expect(200);
      expect(other.body.data.totals).toEqual({
        sales: '10000.00',
        commission: '1200.00',
        tips: '0.00',
        adjustments: '-100.00',
        total: '1100.00',
      });
    });

    it('reconciles commissionable sales with the daily sales report', async () => {
      await t.http.get(`${API}/commissions/summary`).query(range).set(bearer(stylist)).expect(403);
      const summary = (
        await t.http
          .get(`${API}/commissions/summary`)
          .query(range)
          .set(bearer(accountant))
          .expect(200)
      ).body.data;
      const report = (
        await t.http
          .get(`${API}/reports/daily-sales`)
          .query({ ...range, branchId: business.branchId })
          .set(bearer(accountant))
          .expect(200)
      ).body.data;
      type Row = { employeeId: string; sales: string; tips: string; netSales: string };
      const row = (rows: Row[], id: string) => rows.find((r) => r.employeeId === id)!;

      // The report counts sales before refunds; the ledger nets credited amounts.
      expect(row(summary.rows, kamala).sales).toBe(row(report.staff, kamala).netSales);
      expect(sumMoney([row(summary.rows, nimal).sales, '1000.00'])).toBe(
        row(report.staff, nimal).netSales,
      );
      expect(row(summary.rows, nimal).tips).toBe(row(report.staff, nimal).tips);
      expect(summary.totals).toEqual({
        sales: '25000.00',
        commission: '2425.00',
        tips: '300.00',
        adjustments: '-100.00',
        total: '2625.00',
      });

      const stored = await t.owner.commission.findMany({ where: { tenantId: business.tenantId } });
      expect(sumMoney(stored.map((c) => c.amount.toFixed(2)))).toBe(summary.totals.total);
    });
  });

  describe('payroll', () => {
    let runId: string;
    let nimalPayroll: PayrollBody;
    let kamalaPayroll: PayrollBody;
    const payrollOf = (run: { payrolls: PayrollBody[] }, employeeId: string) =>
      run.payrolls.find((p) => p.employeeId === employeeId)!;

    it('keeps payroll to payroll permissions', async () => {
      await t.http.get(`${API}/payroll/runs`).set(bearer(receptionist)).expect(403);
      await t.http.get(`${API}/payroll/runs`).set(bearer(stylist)).expect(403);
      await t.http.get(`${API}/payroll/employees`).set(bearer(accountant)).expect(200);
      await t.http
        .post(`${API}/payroll/contribution-rules`)
        .set(bearer(receptionist))
        .send({ name: 'EPF', kind: 'EMPLOYEE_DEDUCTION', rate: '8' })
        .expect(403);
    });

    it('sets up EPF/ETF, salary structures and an advance', async () => {
      for (const body of [
        { name: 'EPF (employee)', kind: 'EMPLOYEE_DEDUCTION', rate: '8', sortOrder: 0 },
        { name: 'EPF (employer)', kind: 'EMPLOYER_CONTRIBUTION', rate: '12', sortOrder: 1 },
        { name: 'ETF', kind: 'EMPLOYER_CONTRIBUTION', rate: '3', sortOrder: 2 },
      ]) {
        await t.http
          .post(`${API}/payroll/contribution-rules`)
          .set(bearer(accountant))
          .send(body)
          .expect(201);
      }

      const structure = (body: object) =>
        t.http.post(`${API}/payroll/salary-structures`).set(bearer(admin)).send(body);
      const nimalPay = {
        employeeId: nimal,
        effectiveFrom: `${month}-01`,
        basicSalary: '50000',
        items: [{ type: 'EARNING', name: 'Travel', amount: '5000' }],
      };
      const statutoryDeduction = await structure({
        ...nimalPay,
        items: [{ type: 'DEDUCTION', name: 'Loan', amount: '100', statutory: true }],
      }).expect(422);
      expect(statutoryDeduction.body.error.details._reason).toEqual(['STATUTORY_DEDUCTION']);
      await structure(nimalPay).expect(201);
      const twice = await structure(nimalPay).expect(409);
      expect(twice.body.error.details._reason).toEqual(['STRUCTURE_EXISTS']);
      await structure({
        employeeId: kamala,
        effectiveFrom: `${month}-01`,
        basicSalary: '40000',
      }).expect(201);

      const advance = (body: object) =>
        t.http
          .post(`${API}/payroll/advances`)
          .set(bearer(accountant))
          .send({ employeeId: kamala, issuedOn: today, reason: 'Festival advance', ...body });
      const tooLarge = await advance({ amount: '1000', installmentAmount: '2000' }).expect(422);
      expect(tooLarge.body.error.details._reason).toEqual(['INSTALLMENT_TOO_LARGE']);
      await advance({ amount: '6000', installmentAmount: '2000' }).expect(201);

      const people = await t.http.get(`${API}/payroll/employees`).set(bearer(owner)).expect(200);
      expect(
        (people.body.data as { id: string; outstandingAdvances: string }[]).find(
          (e) => e.id === kamala,
        ),
      ).toMatchObject({ outstandingAdvances: '6000.00', salary: { basicSalary: '40000.00' } });
    });

    it('runs the month: salary, commission, tips, statutory, advances', async () => {
      const res = await t.http
        .post(`${API}/payroll/runs`)
        .set(bearer(accountant))
        .send({ month })
        .expect(201);
      runId = res.body.data.id;
      expect(res.body.data).toMatchObject({ status: 'DRAFT', employeeCount: 2 });
      nimalPayroll = payrollOf(res.body.data, nimal);
      kamalaPayroll = payrollOf(res.body.data, kamala);

      expect(nimalPayroll).toMatchObject({
        basicSalary: '50000.00',
        commissionTotal: '1225.00',
        tipTotal: '300.00',
        grossPay: '56525.00',
        totalDeductions: '4000.00',
        employerContributions: '7500.00',
        netPay: '52525.00',
      });
      expect(nimalPayroll.items.map((i) => [i.type, i.name, i.amount])).toEqual([
        ['EARNING', 'Basic salary', '50000.00'],
        ['EARNING', 'Travel', '5000.00'],
        ['EARNING', 'Commission', '1225.00'],
        ['EARNING', 'Tips', '300.00'],
        ['DEDUCTION', 'EPF (employee)', '4000.00'],
        ['EMPLOYER_CONTRIBUTION', 'EPF (employer)', '6000.00'],
        ['EMPLOYER_CONTRIBUTION', 'ETF', '1500.00'],
      ]);
      expect(kamalaPayroll).toMatchObject({
        commissionTotal: '1100.00',
        grossPay: '41100.00',
        totalDeductions: '5200.00',
        employerContributions: '6000.00',
        netPay: '35900.00',
      });
      expect(kamalaPayroll.items.find((i) => i.category === 'ADVANCE')?.amount).toBe('2000.00');
      expect(res.body.data).toMatchObject({
        totalGross: '97625.00',
        totalDeductions: '9200.00',
        totalNet: '88425.00',
        totalEmployer: '13500.00',
      });

      const again = await t.http
        .post(`${API}/payroll/runs`)
        .set(bearer(accountant))
        .send({ month: nextMonth })
        .expect(409);
      expect(again.body.error.details._reason).toEqual(['PAYROLL_OPEN']);
    });

    it('adds and removes lines by hand while a draft', async () => {
      const items = `${API}/payroll/runs/${runId}/payrolls/${nimalPayroll.id}/items`;
      const added = await t.http
        .post(items)
        .set(bearer(accountant))
        .send({ type: 'EARNING', name: 'Festival bonus', amount: '2500' })
        .expect(201);
      expect(payrollOf(added.body.data, nimal)).toMatchObject({
        grossPay: '59025.00',
        netPay: '55025.00',
      });
      const extra = await t.http
        .post(items)
        .set(bearer(accountant))
        .send({ type: 'DEDUCTION', name: 'Uniform', amount: '1000' })
        .expect(201);
      const uniform = payrollOf(extra.body.data, nimal).items.find((i) => i.name === 'Uniform')!;
      expect(uniform.isManual).toBe(true);
      const removed = await t.http
        .delete(`${items}/${uniform.id}`)
        .set(bearer(accountant))
        .expect(200);
      expect(payrollOf(removed.body.data, nimal).netPay).toBe('55025.00');

      // Computed lines are rewritten on every recalculation: take the current one.
      const basic = payrollOf(removed.body.data, nimal).items.find((i) => i.category === 'BASIC')!;
      const notManual = await t.http
        .delete(`${items}/${basic.id}`)
        .set(bearer(accountant))
        .expect(422);
      expect(notManual.body.error.details._reason).toEqual(['NOT_MANUAL']);
    });

    it('is approved only by payroll.approve, and only as reviewed', async () => {
      const approve = (session: Session) =>
        t.http.post(`${API}/payroll/runs/${runId}/approve`).set(bearer(session));
      await approve(accountant).expect(403);
      await approve(admin).expect(403);

      // A sale after the review changes what is owed.
      await sell([service(haircut, nimal)]);
      const changed = await approve(owner).expect(409);
      expect(changed.body.error.details._reason).toEqual(['PAYROLL_CHANGED']);

      const recalculated = await t.http
        .post(`${API}/payroll/runs/${runId}/recalculate`)
        .set(bearer(accountant))
        .expect(200);
      expect(payrollOf(recalculated.body.data, nimal)).toMatchObject({
        commissionTotal: '1725.00',
        grossPay: '59525.00',
        netPay: '55525.00',
      });
      const approved = await approve(owner).expect(200);
      expect(approved.body.data).toMatchObject({ status: 'APPROVED', totalNet: '91425.00' });

      const locked = await t.http
        .post(`${API}/payroll/runs/${runId}/payrolls/${nimalPayroll.id}/items`)
        .set(bearer(accountant))
        .send({ type: 'EARNING', name: 'Late bonus', amount: '100' })
        .expect(409);
      expect(locked.body.error.details._reason).toEqual(['PAYROLL_NOT_DRAFT']);

      // Reopen and approve again.
      await t.http.post(`${API}/payroll/runs/${runId}/reopen`).set(bearer(owner)).expect(200);
      await approve(owner).expect(200);
    });

    it('locks: pays out commissions and tips, recovers advances, freezes everything', async () => {
      await t.http.post(`${API}/payroll/runs/${runId}/lock`).set(bearer(accountant)).expect(403);
      const res = await t.http
        .post(`${API}/payroll/runs/${runId}/lock`)
        .set(bearer(owner))
        .expect(200);
      expect(res.body.data.status).toBe('LOCKED');

      const unsettled = await t.owner.commission.count({
        where: { tenantId: business.tenantId, settledPayrollId: null },
      });
      expect(unsettled).toBe(0);
      expect(
        (await t.owner.commission.findFirstOrThrow({ where: { employeeId: nimal } }))
          .settledPayrollId,
      ).toBe(nimalPayroll.id);
      const advance = await t.owner.employeeAdvance.findFirstOrThrow({
        where: { employeeId: kamala },
      });
      expect(advance.recoveredAmount.toFixed(2)).toBe('2000.00');
      expect(advance.status).toBe('OPEN');
      expect((await statement(stylist).expect(200)).body.data.unsettled).toBe('0.00');

      // Final: the API refuses, and so does the database (even the owner role).
      const del = await t.http
        .delete(`${API}/payroll/runs/${runId}`)
        .set(bearer(owner))
        .expect(409);
      expect(del.body.error.details._reason).toEqual(['PAYROLL_NOT_DRAFT']);
      await t.http.post(`${API}/payroll/runs/${runId}/reopen`).set(bearer(owner)).expect(409);
      await expect(
        t.owner.$executeRaw`UPDATE payroll_periods SET name = 'x' WHERE id = ${runId}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner.$executeRaw`DELETE FROM payroll_periods WHERE id = ${runId}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner
          .$executeRaw`UPDATE payrolls SET net_pay = net_pay + 1 WHERE id = ${nimalPayroll.id}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner
          .$executeRaw`UPDATE payroll_items SET amount = amount + 1 WHERE payroll_id = ${nimalPayroll.id}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner
          .$executeRaw`UPDATE commissions SET settled_payroll_id = NULL WHERE employee_id = ${nimal}::uuid`,
      ).rejects.toThrow();
    });

    it('shows staff their own payslips once locked', async () => {
      const mine = await t.http
        .get(`${API}/payroll/payslips/mine`)
        .set(bearer(stylist))
        .expect(200);
      expect(mine.body.data).toEqual([
        expect.objectContaining({ id: nimalPayroll.id, runId, netPay: '55525.00' }),
      ]);
      const slip = await t.http
        .get(`${API}/payroll/payslips/${nimalPayroll.id}`)
        .set(bearer(stylist))
        .expect(200);
      expect(slip.body.data).toMatchObject({
        business: { name: 'Payroll Salon' },
        run: { id: runId, status: 'LOCKED' },
        payroll: { employeeId: nimal },
      });
      await t.http
        .get(`${API}/payroll/payslips/${kamalaPayroll.id}`)
        .set(bearer(stylist))
        .expect(404);
      await t.http
        .get(`${API}/payroll/payslips/${kamalaPayroll.id}`)
        .set(bearer(accountant))
        .expect(200);
    });

    it('takes back commission refunded after payout in the next run', async () => {
      const repeat = await t.http
        .post(`${API}/payroll/runs`)
        .set(bearer(accountant))
        .send({ month })
        .expect(422);
      expect(repeat.body.error.details._reason).toEqual(['PERIOD_NOT_AFTER_LAST']);

      // Sale A's haircut (375.00 commission, already paid out) is refunded in full.
      await refund(saleA, saleA.items[0]!.id, '2500');
      const next = await t.http
        .post(`${API}/payroll/runs`)
        .set(bearer(accountant))
        .send({ month: nextMonth })
        .expect(201);
      const nimalNext = payrollOf(next.body.data, nimal);
      expect(nimalNext).toMatchObject({
        commissionTotal: '-375.00',
        grossPay: '55000.00',
        totalDeductions: '4375.00',
        netPay: '50625.00',
      });
      expect(nimalNext.items).toContainEqual(
        expect.objectContaining({
          type: 'DEDUCTION',
          category: 'COMMISSION',
          name: 'Commission taken back',
          amount: '375.00',
        }),
      );
      expect(payrollOf(next.body.data, kamala)).toMatchObject({
        totalDeductions: '5200.00',
        netPay: '34800.00',
      });

      // A draft can be thrown away; nothing is paid out.
      await t.http
        .delete(`${API}/payroll/runs/${next.body.data.id}`)
        .set(bearer(accountant))
        .expect(204);
      expect(
        await t.owner.commission.count({
          where: { tenantId: business.tenantId, settledPayrollId: null },
        }),
      ).toBe(1);
    });
  });
});
