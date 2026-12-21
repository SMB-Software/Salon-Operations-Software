import {
  type InvoiceItemType,
  type ItemSalesRow,
  type PaymentMethodType,
  type PaymentMixRow,
  type SalesFigures,
  type StaffSalesRow,
  subtractMoney,
  sumMoney,
} from '@salon/shared';
import type { TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  type GroupBy,
  groupKey,
  inBranches,
  inRange,
  money,
  type ReportScope,
} from './report-scope.js';

type Tx = TenantTransaction;

interface InvoiceGroup {
  key: string;
  invoice_count: number;
  void_count: number;
  gross: string;
  discounts: string;
  net: string;
  service_charge: string;
  tax: string;
  vouchers: string;
  invoiced: string;
  tips: string;
}

interface MoneyGroup {
  key: string;
  amount: string;
}

export const ZERO_FIGURES: SalesFigures = Object.freeze({
  invoiceCount: 0,
  voidCount: 0,
  grossSales: '0.00',
  discounts: '0.00',
  netSales: '0.00',
  serviceCharge: '0.00',
  tax: '0.00',
  giftVouchersSold: '0.00',
  invoiced: '0.00',
  refunds: '0.00',
  tips: '0.00',
  collected: '0.00',
});

/**
 * Sales figures grouped by day, month, branch or all together.
 *
 * Invoice figures count invoices by their business date and leave voided
 * ones out (a void cancels the sale). Refunds count by the credit note's
 * date, money collected by the payment's date (cash basis: a voided
 * invoice's payment and its reversal both appear, on their own days).
 */
export async function salesFigures(
  tx: Tx,
  scope: ReportScope,
  by: GroupBy,
): Promise<Map<string, SalesFigures>> {
  const t = scope.tenantId;
  const key = (date: string, branch: string) => groupKey(by, Prisma.raw(date), Prisma.raw(branch));

  const invoices = await tx.$queryRaw<InvoiceGroup[]>`
    WITH lines AS (
      SELECT ii.invoice_id,
             sum(CASE WHEN ii.type <> 'GIFT_VOUCHER' THEN round(ii.quantity * ii.unit_price, 2) ELSE 0 END) AS gross,
             sum(CASE WHEN ii.type <> 'GIFT_VOUCHER' THEN ii.net_amount ELSE 0 END) AS net,
             sum(CASE WHEN ii.type = 'GIFT_VOUCHER' THEN ii.line_total ELSE 0 END) AS vouchers
        FROM invoice_items ii
        JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
       WHERE ii.tenant_id = ${t}::uuid AND ${inRange(scope, Prisma.sql`i.business_date`)}
             ${inBranches(scope, Prisma.sql`i.branch_id`)}
       GROUP BY ii.invoice_id
    )
    SELECT ${key('i.business_date', 'i.branch_id')} AS key,
           (count(*) FILTER (WHERE i.status <> 'VOID'))::int AS invoice_count,
           (count(*) FILTER (WHERE i.status = 'VOID'))::int AS void_count,
           coalesce(sum(l.gross) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS gross,
           coalesce(sum(i.discount_total) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS discounts,
           coalesce(sum(l.net) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS net,
           coalesce(sum(i.service_charge_total) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS service_charge,
           coalesce(sum(i.tax_total) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS tax,
           coalesce(sum(l.vouchers) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS vouchers,
           coalesce(sum(i.total) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS invoiced,
           coalesce(sum(i.tip_total) FILTER (WHERE i.status <> 'VOID'), 0.00)::text AS tips
      FROM invoices i
      JOIN lines l ON l.invoice_id = i.id
     WHERE i.tenant_id = ${t}::uuid AND ${inRange(scope, Prisma.sql`i.business_date`)}
           ${inBranches(scope, Prisma.sql`i.branch_id`)}
     GROUP BY 1`;

  const refunds = await tx.$queryRaw<MoneyGroup[]>`
    SELECT ${key('c.business_date', 'c.branch_id')} AS key, sum(c.total)::text AS amount
      FROM credit_notes c
     WHERE c.tenant_id = ${t}::uuid AND ${inRange(scope, Prisma.sql`c.business_date`)}
           ${inBranches(scope, Prisma.sql`c.branch_id`)}
     GROUP BY 1`;

  const collected = await tx.$queryRaw<MoneyGroup[]>`
    SELECT ${key('p.business_date', 'p.branch_id')} AS key,
           sum(CASE WHEN p.kind = 'PAYMENT' THEN p.amount ELSE -p.amount END)::text AS amount
      FROM payments p
     WHERE p.tenant_id = ${t}::uuid AND ${inRange(scope, Prisma.sql`p.business_date`)}
           ${inBranches(scope, Prisma.sql`p.branch_id`)}
     GROUP BY 1`;

  const out = new Map<string, SalesFigures>();
  const get = (k: string) => {
    let f = out.get(k);
    if (!f) out.set(k, (f = { ...ZERO_FIGURES }));
    return f;
  };
  for (const d of invoices) {
    Object.assign(get(d.key), {
      invoiceCount: d.invoice_count,
      voidCount: d.void_count,
      grossSales: money(d.gross),
      discounts: money(d.discounts),
      netSales: money(d.net),
      serviceCharge: money(d.service_charge),
      tax: money(d.tax),
      giftVouchersSold: money(d.vouchers),
      invoiced: money(d.invoiced),
      tips: money(d.tips),
    });
  }
  for (const r of refunds) get(r.key).refunds = money(r.amount);
  for (const c of collected) get(c.key).collected = money(c.amount);
  return out;
}

export function totalsOf(rows: readonly SalesFigures[]): SalesFigures {
  const sum = (pick: (d: SalesFigures) => string) => sumMoney(rows.map(pick));
  return {
    invoiceCount: rows.reduce((n, d) => n + d.invoiceCount, 0),
    voidCount: rows.reduce((n, d) => n + d.voidCount, 0),
    grossSales: sum((d) => d.grossSales),
    discounts: sum((d) => d.discounts),
    netSales: sum((d) => d.netSales),
    serviceCharge: sum((d) => d.serviceCharge),
    tax: sum((d) => d.tax),
    giftVouchersSold: sum((d) => d.giftVouchersSold),
    invoiced: sum((d) => d.invoiced),
    refunds: sum((d) => d.refunds),
    tips: sum((d) => d.tips),
    collected: sum((d) => d.collected),
  };
}

/** Money in and out by payment method (by payment date). */
export async function paymentMix(tx: Tx, scope: ReportScope): Promise<PaymentMixRow[]> {
  const rows = await tx.$queryRaw<
    { method_name: string; method_type: PaymentMethodType; received: string; refunded: string }[]
  >`
    SELECT p.method_name, p.method_type::text AS method_type,
           coalesce(sum(p.amount) FILTER (WHERE p.kind = 'PAYMENT'), 0.00)::text AS received,
           coalesce(sum(p.amount) FILTER (WHERE p.kind = 'REFUND'), 0.00)::text AS refunded
      FROM payments p
     WHERE p.tenant_id = ${scope.tenantId}::uuid AND ${inRange(scope, Prisma.sql`p.business_date`)}
           ${inBranches(scope, Prisma.sql`p.branch_id`)}
     GROUP BY p.method_name, p.method_type
     ORDER BY sum(CASE WHEN p.kind = 'PAYMENT' THEN p.amount ELSE -p.amount END) DESC, p.method_name`;
  return rows.map((m) => ({
    methodName: m.method_name,
    methodType: m.method_type,
    received: money(m.received),
    refunded: money(m.refunded),
    net: subtractMoney(money(m.received), money(m.refunded)),
  }));
}

/**
 * What each service, product, package, membership or custom item sold
 * (invoices not voided; gift vouchers left out). Services and products are
 * grouped by their catalogue id, the rest by their name.
 */
export async function itemSales(
  tx: Tx,
  scope: ReportScope,
  limit?: number,
): Promise<ItemSalesRow[]> {
  const rows = await tx.$queryRaw<
    { type: InvoiceItemType; item_id: string | null; name: string; quantity: string; net: string }[]
  >`
    SELECT ii.type::text AS type, coalesce(ii.service_id, ii.product_id) AS item_id,
           min(ii.description) AS name,
           trim_scale(sum(ii.quantity))::text AS quantity, sum(ii.net_amount)::text AS net
      FROM invoice_items ii
      JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
     WHERE ii.tenant_id = ${scope.tenantId}::uuid AND i.status <> 'VOID'
           AND ii.type <> 'GIFT_VOUCHER' AND ${inRange(scope, Prisma.sql`i.business_date`)}
           ${inBranches(scope, Prisma.sql`i.branch_id`)}
     GROUP BY ii.type, coalesce(ii.service_id, ii.product_id),
              CASE WHEN ii.service_id IS NULL AND ii.product_id IS NULL THEN ii.description END
     ORDER BY sum(ii.net_amount) DESC, name
     ${limit ? Prisma.sql`LIMIT ${limit}` : Prisma.empty}`;
  return rows.map((r) => ({
    type: r.type,
    itemId: r.item_id,
    name: r.name,
    quantity: r.quantity,
    netSales: money(r.net),
  }));
}

/** Services performed, net sales and tips per person (invoices not voided). */
export async function staffSales(
  tx: Tx,
  scope: ReportScope,
  limit?: number,
): Promise<StaffSalesRow[]> {
  const t = scope.tenantId;
  const rows = await tx.$queryRaw<
    { employee_id: string; name: string; services: number; net: string; tips: string }[]
  >`
    WITH work AS (
      SELECT ii.employee_id, count(*) FILTER (WHERE ii.type = 'SERVICE') AS services,
             sum(ii.net_amount) AS net
        FROM invoice_items ii
        JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
       WHERE ii.tenant_id = ${t}::uuid AND i.status <> 'VOID'
             AND ii.employee_id IS NOT NULL AND ${inRange(scope, Prisma.sql`i.business_date`)}
             ${inBranches(scope, Prisma.sql`i.branch_id`)}
       GROUP BY ii.employee_id
    ), tips AS (
      SELECT tp.employee_id, sum(tp.amount) AS tips
        FROM invoice_tips tp
        JOIN invoices i ON i.tenant_id = tp.tenant_id AND i.id = tp.invoice_id
       WHERE tp.tenant_id = ${t}::uuid AND i.status <> 'VOID'
             AND ${inRange(scope, Prisma.sql`i.business_date`)}
             ${inBranches(scope, Prisma.sql`i.branch_id`)}
       GROUP BY tp.employee_id
    )
    SELECT e.id AS employee_id, e.full_name AS name,
           coalesce(w.services, 0)::int AS services,
           coalesce(w.net, 0.00)::text AS net,
           coalesce(tp.tips, 0.00)::text AS tips
      FROM work w
      FULL JOIN tips tp ON tp.employee_id = w.employee_id
      JOIN employees e ON e.tenant_id = ${t}::uuid
                      AND e.id = coalesce(w.employee_id, tp.employee_id)
     ORDER BY coalesce(w.net, 0) DESC, e.full_name
     ${limit ? Prisma.sql`LIMIT ${limit}` : Prisma.empty}`;
  return rows.map((s) => ({
    employeeId: s.employee_id,
    name: s.name,
    services: s.services,
    netSales: money(s.net),
    tips: money(s.tips),
  }));
}
