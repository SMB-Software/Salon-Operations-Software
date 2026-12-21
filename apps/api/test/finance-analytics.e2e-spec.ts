/**
 * Phase 7 acceptance (docs/15-development-roadmap.md): expenses with receipts,
 * the finance reports, CSV/XLSX exports, the dashboard and the tenant data
 * export. The reconciliation tests check report figures against the source
 * documents created here (invoices, expenses, stock received and sold,
 * commissions); others check that reports keep to the caller's branches and
 * permissions, and that the data export holds this business's rows only.
 * Requires the test database.
 */
import { randomUUID } from 'node:crypto';
import { localDate, sumMoney } from '@salon/shared';
import type { Response } from 'supertest';
import { unzip } from '../src/common/export/unzip.js';
import {
  addMember,
  API,
  bearer,
  type Business,
  createBusiness,
  createTestApp,
  dbEnabled,
  PASSWORD,
  roleId,
  type Session,
  signUp,
  type TestApp,
  tokenFor,
  uniqueEmail,
} from './support/harness.js';

interface Expense {
  id: string;
  status: string;
  amount: string;
  branch: { id: string };
  attachments: { id: string; fileName: string; contentType: string; sizeBytes: number }[];
}

/** supertest: collect the body as a Buffer whatever its type. */
const binary = (res: Response, done: (err: Error | null, body: Buffer) => void) => {
  // The parser receives the raw response stream, typed as superagent's Response.
  const stream = res as unknown as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on('data', (c: Buffer) => chunks.push(c));
  stream.on('end', () => done(null, Buffer.concat(chunks)));
};

/** The smallest valid PNG header plus padding: enough for the type sniffing. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]);

describe.skipIf(!dbEnabled)('finance and analytics (e2e)', () => {
  const TZ = 'Asia/Colombo';
  const today = localDate(new Date(), TZ);
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let admin: Session;
  let accountant: Session;
  let receptionist: Session;
  let stockKeeper: Session;
  let colomboManager: Session;
  let kandy: string;
  let card: string;
  let category: string;
  let electricity: Expense;
  let rent: Expense;
  let voided: Expense;
  let otherTenantExpense: string;

  const key = () => randomUUID();
  const reason = (res: Response): string | undefined => res.body.error?.details?._reason?.[0];
  const main = () => business.branchId;
  const range = { from: today, to: today };

  const newExpense = (session: Session, body: object) =>
    t.http
      .post(`${API}/expenses`)
      .set(bearer(session))
      .send({
        branchId: main(),
        categoryId: category,
        expenseDate: today,
        paymentMethod: 'CASH',
        ...body,
      });
  const report = (session: Session, name: string, query: object = range) =>
    t.http.get(`${API}/reports/${name}`).query(query).set(bearer(session));
  const download = (session: Session, path: string, query: object) =>
    t.http.get(`${API}${path}`).query(query).set(bearer(session)).buffer(true).parse(binary);
  const sell = async (branchId: string, items: object[]) => {
    const issued = (
      await t.http
        .post(`${API}/sales/invoices`)
        .set(bearer(receptionist))
        .set('Idempotency-Key', key())
        .send({ branchId, items })
        .expect(201)
    ).body.data as { id: string; status: string; balanceDue: string };
    if (issued.status === 'PAID') return;
    await t.http
      .post(`${API}/sales/invoices/${issued.id}/payments`)
      .set(bearer(receptionist))
      .set('Idempotency-Key', key())
      .send({ payments: [{ methodId: card, amount: issued.balanceDue }] })
      .expect(200);
  };

  beforeAll(async () => {
    t = await createTestApp();
    const created = await createBusiness(
      t,
      await signUp(t, uniqueEmail('finance-owner')),
      'Finance Salon',
      'COL',
    );
    owner = created.session;
    business = created.business;
    admin = await addMember(t, owner, 'business-admin', 'Dilani Admin');
    accountant = await addMember(t, owner, 'accountant', 'Ravi Accounts');
    receptionist = await addMember(t, owner, 'receptionist', 'Sanduni Reception');
    stockKeeper = await addMember(t, owner, 'inventory-manager', 'Nimal Stores');
    kandy = (
      await t.http
        .post(`${API}/branches`)
        .set(bearer(owner))
        .send({ name: 'Kandy', code: 'KDY', city: 'Kandy' })
        .expect(201)
    ).body.data.id;

    // A branch manager who works at the main branch only.
    const email = uniqueEmail('col-manager');
    await t.http
      .post(`${API}/users/invitations`)
      .set(bearer(owner))
      .send({
        email,
        fullName: 'Colombo Manager',
        roleIds: [await roleId(t, owner, 'branch-manager')],
        allBranches: false,
        branchIds: [main()],
      })
      .expect(201);
    const accepted = await t.http
      .post(`${API}/auth/accept-invite`)
      .send({ token: tokenFor(t, email), password: PASSWORD })
      .expect(200);
    colomboManager = {
      userId: accepted.body.data.auth.me.user.id,
      email,
      accessToken: accepted.body.data.auth.accessToken,
      cookie: '',
    };

    const settings = await t.http
      .get(`${API}/sales/checkout-settings`)
      .query({ branchId: main() })
      .set(bearer(receptionist))
      .expect(200);
    card = (settings.body.data.paymentMethods as { id: string; type: string }[]).find(
      (m) => m.type === 'CARD',
    )!.id;

    // Source documents: a 10% service commission, a facial at each branch by
    // that branch's therapist, two bottles of shampoo (cost 1500 each) at the
    // main branch out of ten received.
    await t.http
      .post(`${API}/commissions/rules`)
      .set(bearer(owner))
      .send({ name: 'All services', itemType: 'SERVICE', calcType: 'PERCENT', rate: '10' })
      .expect(201);
    const facial = (
      await t.http
        .post(`${API}/services`)
        .set(bearer(owner))
        .send({ name: 'Facial', durationMinutes: 45, price: '4000.00' })
        .expect(201)
    ).body.data.id as string;
    const therapist = async (branchId: string, fullName: string) =>
      (
        await t.http
          .post(`${API}/employees`)
          .set(bearer(owner))
          .send({ branchId, fullName, serviceIds: [facial] })
          .expect(201)
      ).body.data.id as string;
    const kamala = await therapist(main(), 'Kamala Therapist');
    const amali = await therapist(kandy, 'Amali Therapist');
    const shampoo = (
      await t.http
        .post(`${API}/inventory/products`)
        .set(bearer(admin))
        .send({ name: 'Shampoo 250ml', retailPrice: '2400.00', costPrice: '1500.00' })
        .expect(201)
    ).body.data.id as string;
    await t.http
      .post(`${API}/inventory/goods-receipts`)
      .set(bearer(stockKeeper))
      .set('Idempotency-Key', key())
      .send({
        branchId: main(),
        lines: [{ productId: shampoo, quantity: '10', unitCost: '1500.00' }],
      })
      .expect(201);
    await sell(main(), [
      { type: 'SERVICE', serviceId: facial, employeeId: kamala },
      { type: 'PRODUCT', productId: shampoo, quantity: 2 },
    ]);
    await sell(kandy, [{ type: 'SERVICE', serviceId: facial, employeeId: amali }]);

    // Another business with an expense of its own, for the data export.
    const other = await createBusiness(
      t,
      await signUp(t, uniqueEmail('other-owner')),
      'Other Salon',
      'OTH',
    );
    const otherCategories = await t.http
      .get(`${API}/expenses/categories`)
      .set(bearer(other.session))
      .expect(200);
    otherTenantExpense = (
      await t.http
        .post(`${API}/expenses`)
        .set(bearer(other.session))
        .send({
          branchId: other.business.branchId,
          categoryId: otherCategories.body.data[0].id,
          expenseDate: today,
          description: 'Other business rent',
          amount: '777.00',
        })
        .expect(201)
    ).body.data.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('expenses', () => {
    it('seeds categories once and keeps names unique', async () => {
      await t.http.get(`${API}/expenses/categories`).set(bearer(receptionist)).expect(403);
      const list = await t.http.get(`${API}/expenses/categories`).set(bearer(admin)).expect(200);
      const names = (list.body.data as { name: string }[]).map((c) => c.name);
      expect(names.length).toBeGreaterThan(3);
      const again = await t.http.get(`${API}/expenses/categories`).set(bearer(admin)).expect(200);
      expect(again.body.data).toHaveLength(names.length);

      category = (
        await t.http
          .post(`${API}/expenses/categories`)
          .set(bearer(admin))
          .send({ name: 'Electricity bills' })
          .expect(201)
      ).body.data.id;
      const dup = await t.http
        .post(`${API}/expenses/categories`)
        .set(bearer(admin))
        .send({ name: 'ELECTRICITY BILLS' })
        .expect(409);
      expect(reason(dup)).toBe('CATEGORY_NAME_TAKEN');
    });

    it('records expenses with validation, permissions and branch access', async () => {
      await newExpense(receptionist, { description: 'Nope', amount: '10' }).expect(403);
      await newExpense(admin, { description: 'Zero', amount: '0' }).expect(400);
      const future = await newExpense(admin, {
        description: 'Next year',
        amount: '10',
        expenseDate: `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`,
      }).expect(422);
      expect(reason(future)).toBe('FUTURE_DATE');
      const unknown = await newExpense(admin, {
        description: 'Odd',
        amount: '10',
        categoryId: randomUUID(),
      }).expect(422);
      expect(reason(unknown)).toBe('UNKNOWN_CATEGORY');
      // The Colombo manager can't see Kandy, so it doesn't exist for them.
      await newExpense(colomboManager, {
        branchId: kandy,
        description: 'Kandy',
        amount: '10',
      }).expect(404);

      electricity = (
        await newExpense(colomboManager, {
          description: 'CEB bill December',
          amount: '1500.00',
          payee: 'Ceylon Electricity Board',
        }).expect(201)
      ).body.data;
      rent = (
        await newExpense(accountant, {
          branchId: kandy,
          description: 'Kandy rent',
          amount: '50000.00',
          paymentMethod: 'BANK_TRANSFER',
        }).expect(201)
      ).body.data;
      voided = (await newExpense(admin, { description: 'Typo', amount: '999.00' }).expect(201)).body
        .data;
      expect(electricity).toMatchObject({ status: 'ACTIVE', amount: '1500.00' });

      const mine = await t.http.get(`${API}/expenses`).set(bearer(colomboManager)).expect(200);
      const ids = (mine.body.data as Expense[]).map((e) => e.id);
      expect(ids).toContain(electricity.id);
      expect(ids).not.toContain(rent.id);
      await t.http.get(`${API}/expenses/${rent.id}`).set(bearer(colomboManager)).expect(404);
    });

    it('voids with a reason, after which the expense is frozen', async () => {
      await t.http
        .post(`${API}/expenses/${voided.id}/void`)
        .set(bearer(admin))
        .send({ reason: 'x' })
        .expect(400);
      const done = await t.http
        .post(`${API}/expenses/${voided.id}/void`)
        .set(bearer(admin))
        .send({ reason: 'Entered twice' })
        .expect(200);
      expect(done.body.data.status).toBe('VOID');
      const edit = await t.http
        .patch(`${API}/expenses/${voided.id}`)
        .set(bearer(admin))
        .send({ amount: '1.00' })
        .expect(409);
      expect(reason(edit)).toBe('EXPENSE_VOID');
      await t.http
        .post(`${API}/expenses/${voided.id}/void`)
        .set(bearer(admin))
        .send({ reason: 'Entered twice' })
        .expect(409);

      const totals = await t.http
        .get(`${API}/expenses/totals`)
        .query(range)
        .set(bearer(admin))
        .expect(200);
      expect(totals.body.data).toEqual({ count: 2, amount: '51500.00' });
    });

    it('attaches receipts after checking what the file really is', async () => {
      const upload = (body: Buffer, name: string, session: Session = admin) =>
        t.http
          .post(`${API}/expenses/${electricity.id}/attachments`)
          .set(bearer(session))
          .attach('file', body, name);

      await upload(PNG, 'bill.png', receptionist).expect(403);
      const fake = await upload(Buffer.from('MZ not really a picture'), 'bill.png').expect(422);
      expect(reason(fake)).toBe('UNSUPPORTED_FILE_TYPE');
      await upload(Buffer.alloc(5 * 1024 * 1024 + 1, 0x25), 'huge.pdf').expect(413);
      const missing = await t.http
        .post(`${API}/expenses/${electricity.id}/attachments`)
        .set(bearer(admin))
        .expect(422);
      expect(reason(missing)).toBe('FILE_REQUIRED');

      const saved = await upload(PNG, 'CEB bill.png').expect(201);
      const attachment = (saved.body.data as Expense).attachments[0]!;
      expect(attachment).toMatchObject({
        fileName: 'CEB bill.png',
        contentType: 'image/png',
        sizeBytes: PNG.length,
      });

      const link = await t.http
        .get(`${API}/expenses/${electricity.id}/attachments/${attachment.id}/link`)
        .set(bearer(colomboManager))
        .expect(200);
      const path = new URL(link.body.data.url as string).pathname;
      const file = await t.http.get(path).buffer(true).parse(binary).expect(200);
      expect(file.headers['content-type']).toContain('image/png');
      expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);
      await t.http.get(`${path.slice(0, -2)}xx`).expect((res) => {
        expect([401, 403, 404]).toContain(res.status);
      });

      // A void expense keeps its receipts.
      const kept = await t.http
        .post(`${API}/expenses/${rent.id}/attachments`)
        .set(bearer(admin))
        .attach('file', Buffer.from('%PDF-1.7\n%test\n'), 'lease.pdf')
        .expect(201);
      const lease = (kept.body.data as Expense).attachments[0]!;
      const removed = await t.http
        .delete(`${API}/expenses/${rent.id}/attachments/${lease.id}`)
        .set(bearer(admin))
        .expect(200);
      expect(removed.body.data.attachments).toHaveLength(0);
      const onVoid = await t.http
        .post(`${API}/expenses/${voided.id}/attachments`)
        .set(bearer(admin))
        .attach('file', PNG, 'x.png')
        .expect(409);
      expect(reason(onVoid)).toBe('EXPENSE_VOID');
    });
  });

  describe('reports reconcile with the source documents', () => {
    it('profit and loss: sales, product cost, commissions and expenses', async () => {
      const daily = await report(admin, 'daily-sales').expect(200);
      const pnl = (await report(admin, 'profit-and-loss').expect(200)).body.data;
      expect(pnl.total.netSales).toBe(daily.body.data.totals.netSales);
      expect(pnl.total).toMatchObject({
        netSales: '12800.00',
        productCost: '3000.00',
        commissions: '800.00',
        expenses: '51500.00',
        refunds: '0.00',
      });
      expect(sumMoney(pnl.expensesByCategory.map((c: { amount: string }) => c.amount))).toBe(
        '51500.00',
      );
      expect(pnl.periods).toHaveLength(1);
      expect(pnl.periods[0].period).toBe(today);

      const staff = (await report(accountant, 'staff-costs').expect(200)).body.data;
      expect(staff.totals.commissions).toBe(pnl.total.commissions);
      expect(staff.rows).toHaveLength(2);

      const branch = (
        await report(admin, 'profit-and-loss', { ...range, branchId: kandy }).expect(200)
      ).body.data;
      expect(branch.total).toMatchObject({
        netSales: '4000.00',
        productCost: '0.00',
        commissions: '400.00',
        expenses: '50000.00',
      });
    });

    it('sales: totals, branches, items and payment mix', async () => {
      const sales = (await report(admin, 'sales').expect(200)).body.data;
      expect(sales.totals.netSales).toBe('12800.00');
      expect(sales.branches).toHaveLength(2);
      expect(sumMoney(sales.branches.map((b: { netSales: string }) => b.netSales))).toBe(
        '12800.00',
      );
      expect(sumMoney(sales.paymentMix.map((p: { net: string }) => p.net))).toBe(
        sales.totals.collected,
      );
      const names = sales.items.map((i: { name: string }) => i.name);
      expect(names).toEqual(expect.arrayContaining(['Facial', 'Shampoo 250ml']));
    });

    it('expenses report matches the expenses recorded', async () => {
      const r = (await report(accountant, 'expenses').expect(200)).body.data;
      expect(r).toMatchObject({ count: 2, total: '51500.00' });
      expect(r.branches.map((b: { amount: string }) => b.amount).sort()).toEqual([
        '1500.00',
        '50000.00',
      ]);
    });

    it('stock valuation equals the inventory stock values', async () => {
      const valuation = (await report(accountant, 'stock-valuation', {}).expect(200)).body.data;
      const stock = await t.http
        .get(`${API}/inventory/stock`)
        .query({ branchId: main(), pageSize: 100 })
        .set(bearer(stockKeeper))
        .expect(200);
      expect(valuation.totalValue).toBe(
        sumMoney((stock.body.data as { value: string }[]).map((l) => l.value)),
      );
      expect(valuation.totalValue).toBe('12000.00');
      // Before anything was received the stock was worth nothing.
      const before = (
        await report(accountant, 'stock-valuation', { asOf: '2020-01-01' }).expect(200)
      ).body.data;
      expect(before.totalValue).toBe('0.00');
    });
  });

  describe('access', () => {
    it('keeps a branch manager to their branch and away from financial reports', async () => {
      const sales = (await report(colomboManager, 'sales').expect(200)).body.data;
      expect(sales.totals.netSales).toBe('8800.00');
      expect(sales.branches).toHaveLength(1);
      await report(colomboManager, 'sales', { ...range, branchId: kandy }).expect(404);
      await report(colomboManager, 'profit-and-loss').expect(403);
      await report(colomboManager, 'staff-costs').expect(403);
      await report(receptionist, 'sales').expect(403);
    });

    it('checks report ranges', async () => {
      const backwards = await report(admin, 'profit-and-loss', {
        from: today,
        to: '2000-01-01',
      }).expect(422);
      expect(reason(backwards)).toBe('INVALID_RANGE');
      const long = await report(admin, 'sales', { from: '2020-01-01', to: '2022-01-01' }).expect(
        422,
      );
      expect(reason(long)).toBe('RANGE_TOO_LONG');
    });
  });

  describe('exports', () => {
    it('downloads CSV and Excel, audited, with reports.export', async () => {
      const csv = await download(admin, '/reports/profit-and-loss/export', range).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.headers['content-disposition']).toContain(`profit-and-loss-${today}-${today}.csv`);
      const text = (csv.body as Buffer).toString('utf8');
      expect(text.startsWith('\uFEFF')).toBe(true);
      expect(text).toContain('Net sales,12800.00,12800.00');
      expect(text).toContain('Expenses,51500.00,51500.00');

      const xlsx = await download(accountant, '/reports/sales/export', {
        ...range,
        format: 'xlsx',
      }).expect(200);
      const files = unzip(xlsx.body as Buffer);
      expect(files.has('xl/workbook.xml')).toBe(true);
      expect(
        [...files.keys()].filter((n) => n.startsWith('xl/worksheets/')).length,
      ).toBeGreaterThan(1);

      const expenses = await download(colomboManager, '/expenses/export', range).expect(200);
      const lines = (expenses.body as Buffer).toString('utf8').trim().split('\r\n');
      expect(lines).toHaveLength(2); // header + the Colombo bill
      expect(lines[1]).toContain('CEB bill December');

      const audit = await t.http
        .get(`${API}/audit-logs`)
        .query({ action: 'report.exported' })
        .set(bearer(owner))
        .expect(200);
      expect(audit.body.data.length).toBeGreaterThanOrEqual(3);
    });

    it('needs reports.export as well as the view permission', async () => {
      await report(stockKeeper, 'stock-valuation', {}).expect(200);
      await download(stockKeeper, '/reports/stock-valuation/export', {}).expect(403);
      await download(receptionist, '/reports/daily-sales/export', range).expect(403);
    });
  });

  describe('dashboard', () => {
    it('fills only the sections the caller may see', async () => {
      const full = (await t.http.get(`${API}/dashboard`).set(bearer(admin)).expect(200)).body.data;
      expect(full.today).toBe(today);
      expect(full.sales.today.netSales).toBe('12800.00');
      expect(full.sales.trend).toHaveLength(30);
      expect(full.sales.trend.at(-1)).toMatchObject({ date: today, netSales: '12800.00' });
      expect(full.finance.monthToDate.expenses).toBe('51500.00');
      expect(full.stock).toMatchObject({ stockValue: '12000.00' });

      const front = (await t.http.get(`${API}/dashboard`).set(bearer(receptionist)).expect(200))
        .body.data;
      expect(front).toMatchObject({ sales: null, finance: null, stock: null });

      const manager = (await t.http.get(`${API}/dashboard`).set(bearer(colomboManager)).expect(200))
        .body.data;
      expect(manager.sales.today.netSales).toBe('8800.00');
      expect(manager.finance).toBeNull();
      await t.http
        .get(`${API}/dashboard`)
        .query({ branchId: kandy })
        .set(bearer(colomboManager))
        .expect(404);
    });
  });

  describe('tenant data export', () => {
    it('is for the owner only', async () => {
      await t.http.get(`${API}/data-export`).set(bearer(admin)).expect(403);
    });

    it("holds this business's rows and receipts, and nothing of another business", async () => {
      const res = await t.http
        .get(`${API}/data-export`)
        .set(bearer(owner))
        .buffer(true)
        .parse(binary)
        .expect(200);
      expect(res.headers['content-type']).toContain('application/zip');
      const files = unzip(res.body as Buffer);
      const manifest = JSON.parse(files.get('manifest.json')!.toString('utf8'));
      expect(manifest).toMatchObject({
        format: 'salon-data-export',
        tenant: { id: business.tenantId },
        filesSkipped: 0,
      });
      const tables = new Map<string, number>(
        manifest.tables.map((x: { name: string; rows: number }) => [x.name, x.rows]),
      );
      expect(tables.get('expenses')).toBe(3);
      expect(tables.get('invoices')).toBe(2);
      expect(tables.get('tenants')).toBe(1);
      expect(tables.has('idempotency_keys')).toBe(false);
      expect(tables.has('verification_tokens')).toBe(false);

      const expenses = files.get('tables/expenses.csv')!.toString('utf8');
      expect(expenses.split('\r\n')[0]).toContain('tenant_id');
      for (const e of [electricity, rent, voided]) expect(expenses).toContain(e.id);
      expect(expenses).toContain('1500.00');

      const everything = [...files.values()].map((b) => b.toString('latin1')).join('\n');
      expect(everything).not.toContain(otherTenantExpense);
      expect(everything).not.toContain('Other business rent');

      const receipts = [...files.keys()].filter((n) => n.startsWith('files/'));
      expect(receipts).toHaveLength(1);
      expect(Buffer.compare(files.get(receipts[0]!)!, PNG)).toBe(0);
      expect(files.get('tables/members.csv')!.toString('utf8')).toContain(owner.email);

      const audit = await t.http
        .get(`${API}/audit-logs`)
        .query({ action: 'data.exported' })
        .set(bearer(owner))
        .expect(200);
      expect(audit.body.data).toHaveLength(1);
    });
  });
});
