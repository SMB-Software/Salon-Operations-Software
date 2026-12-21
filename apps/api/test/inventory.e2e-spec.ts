/**
 * Phase 6 acceptance (docs/15-development-roadmap.md): the product catalogue
 * and suppliers, purchase orders received in part, stock taken by retail
 * sales and by services' recipes (and put back by voids and refunds),
 * adjustments with reasons, transfers between branches, batches taken first
 * expiry first, low-stock alerts and the negative stock policy. The
 * reconciliation test checks that every balance equals the sum of its
 * movements and that the ledger cannot be edited. Requires the test database.
 */
import { randomUUID } from 'node:crypto';
import type { Response } from 'supertest';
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

interface Product {
  id: string;
  name: string;
  onHand: string;
  costPrice: string | null;
}
interface Level {
  product: { id: string };
  branch: { id: string };
  quantity: string;
  reorderLevel: string | null;
  low: boolean;
  value: string;
}
interface Order {
  id: string;
  number: string;
  status: string;
  total: string;
  lines: {
    id: string;
    product: { id: string };
    quantity: string;
    receivedQuantity: string;
    outstanding: string;
  }[];
  receipts: { id: string }[];
}
interface Invoice {
  id: string;
  status: string;
  balanceDue: string;
  items: { id: string; type: string; productId: string | null; restockedQuantity: string }[];
}

describe.skipIf(!dbEnabled)('inventory and suppliers (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let admin: Session;
  let stockKeeper: Session;
  let accountant: Session;
  let receptionist: Session;
  let colomboManager: Session;
  let kandy: string;
  let card: string;
  let supplier: string;
  let category: string;
  let shampoo: Product;
  let serum: Product;
  let colour: Product;
  let facial: string;
  let kamala: string;

  const key = () => randomUUID();
  const reason = (res: Response): string | undefined => res.body.error?.details?._reason?.[0];
  const main = () => business.branchId;

  const level = async (productId: string, branchId = main()): Promise<string> => {
    const res = await t.http
      .get(`${API}/inventory/stock`)
      .query({ branchId, pageSize: 100 })
      .set(bearer(stockKeeper))
      .expect(200);
    return (res.body.data as Level[]).find((l) => l.product.id === productId)?.quantity ?? '0';
  };
  const newProduct = async (body: object): Promise<Product> =>
    (await t.http.post(`${API}/inventory/products`).set(bearer(admin)).send(body).expect(201)).body
      .data;
  const receive = (body: object, session: Session = stockKeeper) =>
    t.http
      .post(`${API}/inventory/goods-receipts`)
      .set(bearer(session))
      .set('Idempotency-Key', key())
      .send({ branchId: main(), ...body });
  const adjust = (body: object, session: Session = stockKeeper) =>
    t.http
      .post(`${API}/inventory/adjustments`)
      .set(bearer(session))
      .set('Idempotency-Key', key())
      .send({ branchId: main(), ...body });
  const checkout = (items: object[]) =>
    t.http
      .post(`${API}/sales/invoices`)
      .set(bearer(receptionist))
      .set('Idempotency-Key', key())
      .send({ branchId: main(), items });
  const sell = async (items: object[]): Promise<Invoice> => {
    const issued = (await checkout(items).expect(201)).body.data as Invoice;
    if (issued.status === 'PAID') return issued;
    return (
      await t.http
        .post(`${API}/sales/invoices/${issued.id}/payments`)
        .set(bearer(receptionist))
        .set('Idempotency-Key', key())
        .send({ payments: [{ methodId: card, amount: issued.balanceDue }] })
        .expect(200)
    ).body.data;
  };
  const product = (productId: string, quantity = 1) => ({ type: 'PRODUCT', productId, quantity });
  const setPolicy = (allowNegativeStock: boolean) =>
    t.http
      .put(`${API}/inventory/settings`)
      .set(bearer(admin))
      .send({ allowNegativeStock })
      .expect(200);

  beforeAll(async () => {
    t = await createTestApp();
    const created = await createBusiness(
      t,
      await signUp(t, uniqueEmail('stock-owner')),
      'Stock Salon',
      'COL',
    );
    owner = created.session;
    business = created.business;
    admin = await addMember(t, owner, 'business-admin', 'Dilani Admin');
    stockKeeper = await addMember(t, owner, 'inventory-manager', 'Nimal Stores');
    accountant = await addMember(t, owner, 'accountant', 'Ravi Accounts');
    receptionist = await addMember(t, owner, 'receptionist', 'Sanduni Reception');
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
    facial = (
      await t.http
        .post(`${API}/services`)
        .set(bearer(owner))
        .send({ name: 'Facial', durationMinutes: 45, price: '4000.00' })
        .expect(201)
    ).body.data.id;
    kamala = (
      await t.http
        .post(`${API}/employees`)
        .set(bearer(owner))
        .send({ branchId: main(), fullName: 'Kamala Therapist', serviceIds: [facial] })
        .expect(201)
    ).body.data.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('catalogue and suppliers', () => {
    it('keeps the catalogue to inventory.manage and suppliers to suppliers.manage', async () => {
      await t.http
        .post(`${API}/inventory/categories`)
        .set(bearer(receptionist))
        .send({ name: 'Hair care' })
        .expect(403);
      await t.http.post(`${API}/inventory/categories`).send({ name: 'Hair care' }).expect(401);
      category = (
        await t.http
          .post(`${API}/inventory/categories`)
          .set(bearer(admin))
          .send({ name: 'Hair care' })
          .expect(201)
      ).body.data.id;
      const dup = await t.http
        .post(`${API}/inventory/categories`)
        .set(bearer(admin))
        .send({ name: 'hair CARE' })
        .expect(409);
      expect(reason(dup)).toBe('CATEGORY_NAME_TAKEN');

      await t.http
        .post(`${API}/suppliers`)
        .set(bearer(receptionist))
        .send({ name: 'Lanka Beauty Supplies' })
        .expect(403);
      const created = await t.http
        .post(`${API}/suppliers`)
        .set(bearer(stockKeeper))
        .send({ name: 'Lanka Beauty Supplies', phone: '0112345678', email: 'Orders@LBS.lk' })
        .expect(201);
      supplier = created.body.data.id;
      expect(created.body.data).toMatchObject({ phone: '+94112345678', email: 'orders@lbs.lk' });
      await t.http.get(`${API}/suppliers`).set(bearer(accountant)).expect(200);
    });

    it('creates retail and consumable products with their rules', async () => {
      const noPrice = await t.http
        .post(`${API}/inventory/products`)
        .set(bearer(admin))
        .send({ name: 'Shampoo 250ml', isRetail: true });
      expect(noPrice.status).toBe(422);
      expect(reason(noPrice)).toBe('RETAIL_PRICE_REQUIRED');
      const noUse = await t.http
        .post(`${API}/inventory/products`)
        .set(bearer(admin))
        .send({ name: 'Nothing', isRetail: false, isConsumable: false });
      expect(reason(noUse)).toBe('PRODUCT_USE_REQUIRED');

      shampoo = await newProduct({
        name: 'Shampoo 250ml',
        categoryId: category,
        sku: 'SH-250',
        retailPrice: '2400.00',
        costPrice: '1500.00',
        reorderLevel: '5',
      });
      serum = await newProduct({
        name: 'Vitamin C serum',
        retailPrice: '6000.00',
        trackBatches: true,
      });
      colour = await newProduct({
        name: 'Hair colour cream',
        unit: 'ml',
        isRetail: false,
        isConsumable: true,
        costPrice: '4.50',
      });
      expect(shampoo).toMatchObject({ onHand: '0', costPrice: '1500.00' });
      const taken = await t.http
        .post(`${API}/inventory/products`)
        .set(bearer(admin))
        .send({ name: 'Other', sku: 'sh-250', retailPrice: '1.00' })
        .expect(409);
      expect(reason(taken)).toBe('PRODUCT_TAKEN');
      const inUse = await t.http
        .delete(`${API}/inventory/categories/${category}`)
        .set(bearer(admin))
        .expect(409);
      expect(reason(inUse)).toBe('CATEGORY_IN_USE');
    });

    it('lets the till list retail products; others need inventory permissions', async () => {
      const res = await t.http
        .get(`${API}/inventory/products/retail`)
        .query({ branchId: main() })
        .set(bearer(receptionist))
        .expect(200);
      const names = (res.body.data as { name: string }[]).map((p) => p.name);
      expect(names).toEqual(['Shampoo 250ml', 'Vitamin C serum']);
      await t.http.get(`${API}/inventory/products`).set(bearer(receptionist)).expect(403);
      await t.http
        .get(`${API}/inventory/stock`)
        .query({ branchId: main() })
        .set(bearer(receptionist))
        .expect(403);
    });

    it('sets service recipes with consumable products only', async () => {
      const wrong = await t.http
        .put(`${API}/inventory/service-recipes/${facial}`)
        .set(bearer(admin))
        .send({ items: [{ productId: shampoo.id, quantity: '1' }] });
      expect(wrong.status).toBe(422);
      expect(reason(wrong)).toBe('NOT_CONSUMABLE');
      const set = await t.http
        .put(`${API}/inventory/service-recipes/${facial}`)
        .set(bearer(admin))
        .send({ items: [{ productId: colour.id, quantity: '30' }] })
        .expect(200);
      expect(set.body.data).toMatchObject({
        serviceName: 'Facial',
        items: [{ productId: colour.id, quantity: '30', unit: 'ml' }],
      });
    });
  });

  describe('purchasing', () => {
    let order: Order;

    it('drafts, edits and places a purchase order', async () => {
      await t.http
        .post(`${API}/inventory/purchase-orders`)
        .set(bearer(receptionist))
        .send({ branchId: main(), supplierId: supplier, lines: [] })
        .expect(403);
      const draft = await t.http
        .post(`${API}/inventory/purchase-orders`)
        .set(bearer(stockKeeper))
        .send({
          branchId: main(),
          supplierId: supplier,
          lines: [{ productId: shampoo.id, quantity: '10' }],
        })
        .expect(201);
      expect(draft.body.data).toMatchObject({
        number: 'PO-COL-000001',
        status: 'DRAFT',
        total: '15000.00',
      });
      order = (
        await t.http
          .patch(`${API}/inventory/purchase-orders/${draft.body.data.id}`)
          .set(bearer(stockKeeper))
          .send({
            lines: [
              { productId: shampoo.id, quantity: '12', unitCost: '1400.00' },
              { productId: colour.id, quantity: '1000' },
            ],
          })
          .expect(200)
      ).body.data;
      expect(order.total).toBe('21300.00');

      const early = await receive({
        purchaseOrderId: order.id,
        lines: [{ productId: shampoo.id, quantity: '1' }],
      }).expect(409);
      expect(reason(early)).toBe('PO_NOT_RECEIVABLE');

      order = (
        await t.http
          .post(`${API}/inventory/purchase-orders/${order.id}/order`)
          .set(bearer(stockKeeper))
          .expect(200)
      ).body.data;
      expect(order.status).toBe('ORDERED');
      const locked = await t.http
        .patch(`${API}/inventory/purchase-orders/${order.id}`)
        .set(bearer(stockKeeper))
        .send({ notes: 'late' })
        .expect(409);
      expect(reason(locked)).toBe('PO_NOT_DRAFT');
    });

    it('receives part of an order, refuses over-receipt, then closes the rest', async () => {
      const first = await receive({
        purchaseOrderId: order.id,
        supplierReference: 'DN-778',
        lines: [
          { productId: shampoo.id, quantity: '8' },
          { productId: colour.id, quantity: '1000' },
        ],
      }).expect(201);
      expect(first.body.data).toMatchObject({
        number: 'GRN-COL-000001',
        total: '15700.00',
        purchaseOrder: { id: order.id },
      });
      let current = (
        await t.http
          .get(`${API}/inventory/purchase-orders/${order.id}`)
          .set(bearer(stockKeeper))
          .expect(200)
      ).body.data as Order;
      expect(current.status).toBe('PARTIALLY_RECEIVED');
      expect(current.lines.find((l) => l.product.id === shampoo.id)).toMatchObject({
        receivedQuantity: '8',
        outstanding: '4',
      });

      const over = await receive({
        purchaseOrderId: order.id,
        lines: [{ productId: shampoo.id, quantity: '5' }],
      }).expect(422);
      expect(reason(over)).toBe('OVER_RECEIPT');
      const notOnOrder = await receive({
        purchaseOrderId: order.id,
        lines: [{ productId: serum.id, quantity: '1', batchNumber: 'X1' }],
      }).expect(422);
      expect(reason(notOnOrder)).toBe('NOT_ON_ORDER');

      const cannotCancel = await t.http
        .post(`${API}/inventory/purchase-orders/${order.id}/cancel`)
        .set(bearer(stockKeeper))
        .send({ reason: 'Not needed' })
        .expect(409);
      expect(reason(cannotCancel)).toBe('PO_NOT_CANCELLABLE');
      current = (
        await t.http
          .post(`${API}/inventory/purchase-orders/${order.id}/close`)
          .set(bearer(stockKeeper))
          .send({ reason: 'Supplier out of stock' })
          .expect(200)
      ).body.data;
      expect(current.status).toBe('CLOSED');

      expect(await level(shampoo.id)).toBe('8');
      expect(await level(colour.id)).toBe('1000');
      const product = await t.http
        .get(`${API}/inventory/products/${shampoo.id}`)
        .set(bearer(stockKeeper))
        .expect(200);
      expect(product.body.data.costPrice).toBe('1400.00');
    });

    it('receives batches without an order and refuses a batch-less receipt', async () => {
      const noBatch = await receive({
        supplierId: supplier,
        lines: [{ productId: serum.id, quantity: '2', unitCost: '3000.00' }],
      }).expect(422);
      expect(reason(noBatch)).toBe('BATCH_REQUIRED');
      await receive({
        supplierId: supplier,
        lines: [
          {
            productId: serum.id,
            quantity: '3',
            unitCost: '3000.00',
            batchNumber: 'LATE-1',
            expiresOn: '2028-06-30',
          },
          {
            productId: serum.id,
            quantity: '2',
            unitCost: '3000.00',
            batchNumber: 'SOON-1',
            expiresOn: '2027-03-31',
          },
        ],
      }).expect(201);
      const mismatch = await receive({
        lines: [
          {
            productId: serum.id,
            quantity: '1',
            unitCost: '3000.00',
            batchNumber: 'SOON-1',
            expiresOn: '2027-04-30',
          },
        ],
      }).expect(422);
      expect(reason(mismatch)).toBe('BATCH_EXPIRY_MISMATCH');
      expect(await level(serum.id)).toBe('5');
    });

    it('replays a receipt retried with the same key', async () => {
      const idempotencyKey = key();
      const body = {
        branchId: main(),
        lines: [{ productId: shampoo.id, quantity: '2', unitCost: '1400.00' }],
      };
      const one = await t.http
        .post(`${API}/inventory/goods-receipts`)
        .set(bearer(stockKeeper))
        .set('Idempotency-Key', idempotencyKey)
        .send(body)
        .expect(201);
      const two = await t.http
        .post(`${API}/inventory/goods-receipts`)
        .set(bearer(stockKeeper))
        .set('Idempotency-Key', idempotencyKey)
        .send(body)
        .expect(201);
      expect(two.body.data.id).toBe(one.body.data.id);
      expect(await level(shampoo.id)).toBe('10');
    });
  });

  describe('sales and services', () => {
    let sale: Invoice;

    it('takes retail products and recipe products at checkout', async () => {
      sale = await sell([
        product(shampoo.id, 2),
        { type: 'SERVICE', serviceId: facial, employeeId: kamala, quantity: 1 },
      ]);
      const line = sale.items.find((i) => i.type === 'PRODUCT')!;
      expect(line.productId).toBe(shampoo.id);
      expect(await level(shampoo.id)).toBe('8');
      expect(await level(colour.id)).toBe('970');
    });

    it('takes batches first expiry first', async () => {
      await sell([product(serum.id, 3)]);
      const batches = await t.http
        .get(`${API}/inventory/stock/batches`)
        .query({ branchId: main(), productId: serum.id })
        .set(bearer(stockKeeper))
        .expect(200);
      expect(batches.body.data).toEqual([
        expect.objectContaining({ batchNumber: 'LATE-1', quantity: '2' }),
      ]);
    });

    it('refuses a sale the branch cannot cover unless negative stock is allowed', async () => {
      const short = await checkout([product(serum.id, 3)]).expect(422);
      expect(reason(short)).toBe('INSUFFICIENT_STOCK');
      expect(await level(serum.id)).toBe('2');

      await setPolicy(true);
      await sell([product(serum.id, 3)]);
      expect(await level(serum.id)).toBe('-1');
      await setPolicy(false);
    });

    it('never blocks a service on its recipe', async () => {
      await adjust({
        reason: 'COUNT',
        lines: [{ productId: colour.id, countedQuantity: '10' }],
      }).expect(201);
      await sell([{ type: 'SERVICE', serviceId: facial, employeeId: kamala, quantity: 1 }]);
      expect(await level(colour.id)).toBe('-20');
    });

    it('puts stock back on a refund (restocked units only) and on a void', async () => {
      const line = sale.items.find((i) => i.type === 'PRODUCT')!;
      const notProduct = sale.items.find((i) => i.type === 'SERVICE')!;
      const wrong = await t.http
        .post(`${API}/sales/invoices/${sale.id}/refunds`)
        .set(bearer(owner))
        .set('Idempotency-Key', key())
        .send({
          reason: 'Returned',
          items: [{ invoiceItemId: notProduct.id, amount: '100.00', restockQuantity: '1' }],
          payments: [{ methodId: card, amount: '100.00' }],
        })
        .expect(422);
      expect(reason(wrong)).toBe('RESTOCK_PRODUCTS_ONLY');
      const before = await level(shampoo.id);
      const refunded = await t.http
        .post(`${API}/sales/invoices/${sale.id}/refunds`)
        .set(bearer(owner))
        .set('Idempotency-Key', key())
        .send({
          reason: 'Returned unopened',
          items: [{ invoiceItemId: line.id, amount: '2400.00', restockQuantity: '1' }],
          payments: [{ methodId: card, amount: '2400.00' }],
        })
        .expect(201);
      expect(refunded.body.data).toBeDefined();
      expect(Number(await level(shampoo.id))).toBe(Number(before) + 1);
      const invoice = (
        await t.http.get(`${API}/sales/invoices/${sale.id}`).set(bearer(owner)).expect(200)
      ).body.data as Invoice;
      expect(invoice.items.find((i) => i.id === line.id)!.restockedQuantity).toBe('1');

      const fresh = await sell([
        product(shampoo.id, 1),
        { type: 'SERVICE', serviceId: facial, employeeId: kamala, quantity: 1 },
      ]);
      const shampooBefore = await level(shampoo.id);
      const colourBefore = await level(colour.id);
      await t.http
        .post(`${API}/sales/invoices/${fresh.id}/void`)
        .set(bearer(owner))
        .set('Idempotency-Key', key())
        .send({ reason: 'Rung up by mistake' })
        .expect(200);
      expect(Number(await level(shampoo.id))).toBe(Number(shampooBefore) + 1);
      expect(Number(await level(colour.id))).toBe(Number(colourBefore) + 30);
    });
  });

  describe('adjustments and transfers', () => {
    it('adjusts with a reason and works out counts', async () => {
      await adjust(
        { reason: 'DAMAGED', lines: [{ productId: shampoo.id, quantity: '-1' }] },
        receptionist,
      ).expect(403);
      const held = await level(shampoo.id);
      const damaged = await adjust({
        reason: 'DAMAGED',
        note: 'Dropped',
        lines: [{ productId: shampoo.id, quantity: '-1' }],
      }).expect(201);
      expect(damaged.body.data).toMatchObject({
        number: 'ADJ-COL-000002',
        reason: 'DAMAGED',
        lines: [{ quantity: '-1', balanceAfter: String(Number(held) - 1) }],
      });
      const noChange = await adjust({
        reason: 'COUNT',
        lines: [{ productId: shampoo.id, countedQuantity: String(Number(held) - 1) }],
      }).expect(422);
      expect(reason(noChange)).toBe('NO_CHANGE');
      const tooMuch = await adjust({
        reason: 'LOST',
        lines: [{ productId: shampoo.id, quantity: '-500' }],
      }).expect(422);
      expect(reason(tooMuch)).toBe('INSUFFICIENT_STOCK');
      await adjust({
        reason: 'COUNT',
        lines: [{ productId: shampoo.id, countedQuantity: '6' }],
      }).expect(201);
      expect(await level(shampoo.id)).toBe('6');
    });

    it('flags low stock against the product or branch reorder level', async () => {
      let low = await t.http.get(`${API}/inventory/stock/low`).set(bearer(stockKeeper)).expect(200);
      // Shampoo (6 > 5) is fine at the main branch, but Kandy has none.
      expect(
        (low.body.data as Level[])
          .filter((l) => l.product.id === shampoo.id)
          .map((l) => l.branch.id),
      ).toEqual([kandy]);
      await t.http
        .patch(`${API}/inventory/stock/reorder-level`)
        .set(bearer(stockKeeper))
        .send({ branchId: main(), productId: shampoo.id, reorderLevel: '6' })
        .expect(200);
      low = await t.http
        .get(`${API}/inventory/stock/low`)
        .query({ branchId: main() })
        .set(bearer(stockKeeper))
        .expect(200);
      expect(low.body.data).toEqual([
        expect.objectContaining({
          product: expect.objectContaining({ id: shampoo.id }),
          quantity: '6',
          reorderLevel: '6',
          branchReorderLevel: '6',
          low: true,
          value: '8400.00',
        }),
      ]);
    });

    it('sends stock to another branch and receives it there', async () => {
      const same = await t.http
        .post(`${API}/inventory/transfers`)
        .set(bearer(stockKeeper))
        .set('Idempotency-Key', key())
        .send({
          fromBranchId: main(),
          toBranchId: main(),
          lines: [{ productId: shampoo.id, quantity: '1' }],
        })
        .expect(422);
      expect(reason(same)).toBe('SAME_BRANCH');
      const sent = await t.http
        .post(`${API}/inventory/transfers`)
        .set(bearer(colomboManager))
        .set('Idempotency-Key', key())
        .send({
          fromBranchId: main(),
          toBranchId: kandy,
          lines: [{ productId: shampoo.id, quantity: '2' }],
        })
        .expect(201);
      expect(sent.body.data).toMatchObject({ number: 'TRF-COL-000001', status: 'IN_TRANSIT' });
      const destinations = await t.http
        .get(`${API}/inventory/transfers/destinations`)
        .set(bearer(colomboManager))
        .expect(200);
      expect((destinations.body.data as { id: string }[]).map((b) => b.id)).toContain(kandy);
      expect(await level(shampoo.id)).toBe('4');
      expect(await level(shampoo.id, kandy)).toBe('0');

      // The Colombo manager cannot receive at Kandy.
      await t.http
        .post(`${API}/inventory/transfers/${sent.body.data.id}/receive`)
        .set(bearer(colomboManager))
        .expect(403);
      await t.http
        .post(`${API}/inventory/transfers/${sent.body.data.id}/receive`)
        .set(bearer(stockKeeper))
        .expect(200);
      expect(await level(shampoo.id, kandy)).toBe('2');
      const again = await t.http
        .post(`${API}/inventory/transfers/${sent.body.data.id}/cancel`)
        .set(bearer(stockKeeper))
        .send({ reason: 'Too late' })
        .expect(409);
      expect(reason(again)).toBe('TRANSFER_NOT_IN_TRANSIT');
    });

    it('returns a cancelled transfer to the sender', async () => {
      const sent = await t.http
        .post(`${API}/inventory/transfers`)
        .set(bearer(stockKeeper))
        .set('Idempotency-Key', key())
        .send({
          fromBranchId: main(),
          toBranchId: kandy,
          lines: [{ productId: shampoo.id, quantity: '1' }],
        })
        .expect(201);
      expect(await level(shampoo.id)).toBe('3');
      await t.http
        .post(`${API}/inventory/transfers/${sent.body.data.id}/cancel`)
        .set(bearer(stockKeeper))
        .send({ reason: 'Wrong branch' })
        .expect(200);
      expect(await level(shampoo.id)).toBe('4');
    });

    it('hides other branches from branch-scoped users', async () => {
      await t.http
        .get(`${API}/inventory/stock`)
        .query({ branchId: kandy })
        .set(bearer(colomboManager))
        .expect(404);
      const movements = await t.http
        .get(`${API}/inventory/stock/movements`)
        .query({ limit: 100 })
        .set(bearer(colomboManager))
        .expect(200);
      expect(
        (movements.body.data as { branch: { id: string } }[]).every((m) => m.branch.id === main()),
      ).toBe(true);
    });
  });

  describe('concurrency', () => {
    it('lets only as many concurrent sales through as there is stock', async () => {
      const last = await newProduct({ name: 'Limited edition oil', retailPrice: '900.00' });
      await adjust({ reason: 'OPENING', lines: [{ productId: last.id, quantity: '3' }] }).expect(
        201,
      );
      const results = await Promise.all(
        Array.from({ length: 6 }, () => checkout([product(last.id, 1)])),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(3);
      expect(
        results.filter((r) => r.status === 422).every((r) => reason(r) === 'INSUFFICIENT_STOCK'),
      ).toBe(true);
      expect(await level(last.id)).toBe('0');
    });
  });

  describe('reconciliation', () => {
    it('keeps every balance equal to the sum of its movements', async () => {
      const mismatched = await t.owner.$queryRaw<{ product_id: string }[]>`
        SELECT b.product_id FROM stock_balances b
        LEFT JOIN (
          SELECT tenant_id, branch_id, product_id, sum(quantity) AS total FROM stock_movements
          GROUP BY tenant_id, branch_id, product_id
        ) m USING (tenant_id, branch_id, product_id)
        WHERE b.tenant_id = ${business.tenantId}::uuid AND b.quantity <> coalesce(m.total, 0)`;
      expect(mismatched).toEqual([]);
      const lastAfter = await t.owner.$queryRaw<{ ok: boolean }[]>`
        SELECT bool_and(b.quantity = last.balance_after) AS ok FROM stock_balances b
        JOIN LATERAL (
          SELECT balance_after FROM stock_movements m
          WHERE m.tenant_id = b.tenant_id AND m.branch_id = b.branch_id AND m.product_id = b.product_id
          ORDER BY created_at DESC, id DESC LIMIT 1
        ) last ON true
        WHERE b.tenant_id = ${business.tenantId}::uuid`;
      expect(lastAfter[0]!.ok).toBe(true);
      const count = await t.owner.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM stock_movements WHERE tenant_id = ${business.tenantId}::uuid`;
      expect(Number(count[0]!.n)).toBeGreaterThan(20);
    });

    it('refuses to edit the ledger or a balance on its own', async () => {
      await expect(
        t.owner.$executeRaw`UPDATE stock_movements SET quantity = 100
          WHERE tenant_id = ${business.tenantId}::uuid`,
      ).rejects.toThrow();
      await expect(
        t.owner.$executeRaw`UPDATE stock_balances SET quantity = quantity + 1
          WHERE tenant_id = ${business.tenantId}::uuid AND product_id = ${shampoo.id}::uuid`,
      ).rejects.toThrow();
    });

    it('records the stock documents in the audit log', async () => {
      const res = await t.http
        .get(`${API}/audit-logs`)
        .query({ entityType: 'goods-receipt' })
        .set(bearer(owner))
        .expect(200);
      expect((res.body.data as { action: string }[]).map((e) => e.action)).toContain(
        'stock.received',
      );
    });
  });
});
