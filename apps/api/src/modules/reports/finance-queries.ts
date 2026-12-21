import {
  type CategoryAmount,
  type ExpensePaymentMethod,
  fromCents,
  lineCost,
  type PayrollRunRef,
  type ProfitAndLossInputs,
  type StaffCostRow,
  staffTotalCost,
  type StockValuationRow,
  subtractMoney,
  sumMoney,
  sumQuantity,
  toCents,
  ZERO_PROFIT_AND_LOSS_INPUTS,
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

interface KeyedMoney {
  key: string;
  amount: string;
}

const keyed = (rows: readonly KeyedMoney[]) => new Map(rows.map((r) => [r.key, money(r.amount)]));

/**
 * The sums behind a profit and loss statement, per period (ADR-020: read
 * live from the ledgers). Each figure is counted on its own local date:
 * invoices and credit notes on their business dates, stock movements on
 * theirs, commissions when earned, expenses on their date, and payroll runs
 * (approved or locked) on the last day of their period.
 */
export async function profitAndLossInputs(
  tx: Tx,
  scope: ReportScope,
  by: GroupBy,
): Promise<{
  periods: Map<string, ProfitAndLossInputs>;
  memo: Map<string, { tax: string; tips: string; vouchers: string; collected: string }>;
  uncostedMovements: number;
  draftPayrollRuns: number;
}> {
  const t = scope.tenantId;
  const key = (date: string, branch: string) => groupKey(by, Prisma.raw(date), Prisma.raw(branch));

  const sales = await tx.$queryRaw<
    {
      key: string;
      net: string;
      service_charge: string;
      tax: string;
      tips: string;
      vouchers: string;
    }[]
  >`
    WITH lines AS (
      SELECT ii.invoice_id,
             sum(ii.net_amount) FILTER (WHERE ii.type <> 'GIFT_VOUCHER') AS net,
             sum(ii.line_total) FILTER (WHERE ii.type = 'GIFT_VOUCHER') AS vouchers
        FROM invoice_items ii
        JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
       WHERE ii.tenant_id = ${t}::uuid AND i.status <> 'VOID'
             AND ${inRange(scope, Prisma.sql`i.business_date`)} ${inBranches(scope, Prisma.sql`i.branch_id`)}
       GROUP BY ii.invoice_id
    )
    SELECT ${key('i.business_date', 'i.branch_id')} AS key,
           coalesce(sum(l.net), 0)::text AS net,
           sum(i.service_charge_total)::text AS service_charge,
           sum(i.tax_total)::text AS tax,
           sum(i.tip_total)::text AS tips,
           coalesce(sum(l.vouchers), 0)::text AS vouchers
      FROM invoices i
      JOIN lines l ON l.invoice_id = i.id
     WHERE i.tenant_id = ${t}::uuid AND i.status <> 'VOID'
       AND ${inRange(scope, Prisma.sql`i.business_date`)} ${inBranches(scope, Prisma.sql`i.branch_id`)}
     GROUP BY 1`;

  // Credit notes: their revenue lines (not gift vouchers) and the service charge given back.
  const refunds = await tx.$queryRaw<{ key: string; net: string; service_charge: string }[]>`
    SELECT ${key('c.business_date', 'c.branch_id')} AS key,
           coalesce(sum(x.net), 0)::text AS net,
           sum(c.service_charge_total)::text AS service_charge
      FROM credit_notes c
      LEFT JOIN LATERAL (
        SELECT sum(ci.net_amount) AS net
          FROM credit_note_items ci
          JOIN invoice_items ii ON ii.tenant_id = ci.tenant_id AND ii.id = ci.invoice_item_id
         WHERE ci.tenant_id = c.tenant_id AND ci.credit_note_id = c.id AND ii.type <> 'GIFT_VOUCHER'
      ) x ON true
     WHERE c.tenant_id = ${t}::uuid
       AND ${inRange(scope, Prisma.sql`c.business_date`)} ${inBranches(scope, Prisma.sql`c.branch_id`)}
     GROUP BY 1`;

  // Stock at cost: outflows are negative quantities, so cost = −Σ quantity × unit cost.
  const stock = await tx.$queryRaw<
    { key: string; products: string; consumables: string; losses: string; uncosted: number }[]
  >`
    SELECT ${key('m.business_date', 'm.branch_id')} AS key,
           coalesce(-sum(round(m.quantity * coalesce(m.unit_cost, 0), 2))
             FILTER (WHERE m.type IN ('SALE', 'SALE_RETURN')), 0)::text AS products,
           coalesce(-sum(round(m.quantity * coalesce(m.unit_cost, 0), 2))
             FILTER (WHERE m.type IN ('CONSUMPTION', 'CONSUMPTION_RETURN')), 0)::text AS consumables,
           coalesce(-sum(round(m.quantity * coalesce(m.unit_cost, 0), 2))
             FILTER (WHERE m.type = 'ADJUSTMENT'), 0)::text AS losses,
           (count(*) FILTER (WHERE m.unit_cost IS NULL))::int AS uncosted
      FROM stock_movements m
     WHERE m.tenant_id = ${t}::uuid
       AND m.type IN ('SALE', 'SALE_RETURN', 'CONSUMPTION', 'CONSUMPTION_RETURN', 'ADJUSTMENT')
       AND ${inRange(scope, Prisma.sql`m.business_date`)} ${inBranches(scope, Prisma.sql`m.branch_id`)}
     GROUP BY 1`;

  const commissions = await tx.$queryRaw<KeyedMoney[]>`
    SELECT ${key('c.earned_on', 'c.branch_id')} AS key, sum(c.amount)::text AS amount
      FROM commissions c
     WHERE c.tenant_id = ${t}::uuid AND c.kind IN ('COMMISSION', 'ADJUSTMENT')
       AND ${inRange(scope, Prisma.sql`c.earned_on`)} ${inBranches(scope, Prisma.sql`c.branch_id`)}
     GROUP BY 1`;

  const payroll = await tx.$queryRaw<{ key: string; salaries: string; employer: string }[]>`
    SELECT ${key('pp.end_date', 'p.branch_id')} AS key,
           sum(p.gross_pay - p.commission_total - p.tip_total)::text AS salaries,
           sum(p.employer_contributions)::text AS employer
      FROM payrolls p
      JOIN payroll_periods pp ON pp.tenant_id = p.tenant_id AND pp.id = p.period_id
     WHERE p.tenant_id = ${t}::uuid AND pp.status IN ('APPROVED', 'LOCKED')
       AND ${inRange(scope, Prisma.sql`pp.end_date`)} ${inBranches(scope, Prisma.sql`p.branch_id`)}
     GROUP BY 1`;

  const [drafts] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM payroll_periods pp
     WHERE pp.tenant_id = ${t}::uuid AND pp.status = 'DRAFT'
       AND ${inRange(scope, Prisma.sql`pp.end_date`)}`;

  const expenses = await tx.$queryRaw<KeyedMoney[]>`
    SELECT ${key('e.expense_date', 'e.branch_id')} AS key, sum(e.amount)::text AS amount
      FROM expenses e
     WHERE e.tenant_id = ${t}::uuid AND e.status = 'ACTIVE'
       AND ${inRange(scope, Prisma.sql`e.expense_date`)} ${inBranches(scope, Prisma.sql`e.branch_id`)}
     GROUP BY 1`;

  const collected = await tx.$queryRaw<KeyedMoney[]>`
    SELECT ${key('p.business_date', 'p.branch_id')} AS key,
           sum(CASE WHEN p.kind = 'PAYMENT' THEN p.amount ELSE -p.amount END)::text AS amount
      FROM payments p
     WHERE p.tenant_id = ${t}::uuid
       AND ${inRange(scope, Prisma.sql`p.business_date`)} ${inBranches(scope, Prisma.sql`p.branch_id`)}
     GROUP BY 1`;

  const periods = new Map<string, ProfitAndLossInputs>();
  const memo = new Map<
    string,
    { tax: string; tips: string; vouchers: string; collected: string }
  >();
  const p = (k: string) => {
    let v = periods.get(k);
    if (!v) periods.set(k, (v = { ...ZERO_PROFIT_AND_LOSS_INPUTS }));
    return v;
  };
  const m = (k: string) => {
    let v = memo.get(k);
    if (!v) memo.set(k, (v = { tax: '0.00', tips: '0.00', vouchers: '0.00', collected: '0.00' }));
    return v;
  };
  for (const r of sales) {
    p(r.key).netSales = money(r.net);
    p(r.key).serviceCharge = money(r.service_charge);
    Object.assign(m(r.key), {
      tax: money(r.tax),
      tips: money(r.tips),
      vouchers: money(r.vouchers),
    });
  }
  for (const r of refunds) {
    p(r.key).refunds = money(r.net);
    p(r.key).serviceCharge = subtractMoney(p(r.key).serviceCharge, money(r.service_charge));
  }
  let uncosted = 0;
  for (const r of stock) {
    Object.assign(p(r.key), {
      productCost: money(r.products),
      consumablesCost: money(r.consumables),
      stockLosses: money(r.losses),
    });
    uncosted += r.uncosted;
  }
  for (const [k, v] of keyed(commissions)) p(k).commissions = v;
  for (const r of payroll) {
    p(r.key).salaries = money(r.salaries);
    p(r.key).employerContributions = money(r.employer);
  }
  for (const [k, v] of keyed(expenses)) p(k).expenses = v;
  for (const [k, v] of keyed(collected)) m(k).collected = v;
  return { periods, memo, uncostedMovements: uncosted, draftPayrollRuns: drafts?.n ?? 0 };
}

/** Active expenses per category, largest first. */
export async function expensesByCategory(tx: Tx, scope: ReportScope): Promise<CategoryAmount[]> {
  const rows = await tx.$queryRaw<{ id: string; name: string; n: number; amount: string }[]>`
    SELECT c.id, c.name, count(*)::int AS n, sum(e.amount)::text AS amount
      FROM expenses e
      JOIN expense_categories c ON c.tenant_id = e.tenant_id AND c.id = e.category_id
     WHERE e.tenant_id = ${scope.tenantId}::uuid AND e.status = 'ACTIVE'
       AND ${inRange(scope, Prisma.sql`e.expense_date`)} ${inBranches(scope, Prisma.sql`e.branch_id`)}
     GROUP BY c.id, c.name
     ORDER BY sum(e.amount) DESC, c.name`;
  return rows.map((r) => ({ categoryId: r.id, name: r.name, count: r.n, amount: money(r.amount) }));
}

export async function expenseBreakdown(tx: Tx, scope: ReportScope, by: GroupBy) {
  const t = scope.tenantId;
  const trend = await tx.$queryRaw<KeyedMoney[]>`
    SELECT ${groupKey(by, Prisma.sql`e.expense_date`, Prisma.sql`e.branch_id`)} AS key,
           sum(e.amount)::text AS amount
      FROM expenses e
     WHERE e.tenant_id = ${t}::uuid AND e.status = 'ACTIVE'
       AND ${inRange(scope, Prisma.sql`e.expense_date`)} ${inBranches(scope, Prisma.sql`e.branch_id`)}
     GROUP BY 1`;
  const branches = await tx.$queryRaw<{ id: string; name: string; n: number; amount: string }[]>`
    SELECT b.id, b.name, count(*)::int AS n, sum(e.amount)::text AS amount
      FROM expenses e
      JOIN branches b ON b.tenant_id = e.tenant_id AND b.id = e.branch_id
     WHERE e.tenant_id = ${t}::uuid AND e.status = 'ACTIVE'
       AND ${inRange(scope, Prisma.sql`e.expense_date`)} ${inBranches(scope, Prisma.sql`e.branch_id`)}
     GROUP BY b.id, b.name
     ORDER BY sum(e.amount) DESC, b.name`;
  const methods = await tx.$queryRaw<{ method: ExpensePaymentMethod; n: number; amount: string }[]>`
    SELECT e.payment_method::text AS method, count(*)::int AS n, sum(e.amount)::text AS amount
      FROM expenses e
     WHERE e.tenant_id = ${t}::uuid AND e.status = 'ACTIVE'
       AND ${inRange(scope, Prisma.sql`e.expense_date`)} ${inBranches(scope, Prisma.sql`e.branch_id`)}
     GROUP BY 1
     ORDER BY sum(e.amount) DESC`;
  return {
    trend: keyed(trend),
    branches: branches.map((b) => ({
      branchId: b.id,
      name: b.name,
      count: b.n,
      amount: money(b.amount),
    })),
    paymentMethods: methods.map((r) => ({
      paymentMethod: r.method,
      count: r.n,
      amount: money(r.amount),
    })),
  };
}

/**
 * Per person: net sales of the lines they did, the commissions ledger
 * (commissions, adjustments, tips) by the date earned, and approved or locked
 * payroll runs ending in the range.
 */
export async function staffCosts(
  tx: Tx,
  scope: ReportScope,
): Promise<{ rows: StaffCostRow[]; runs: PayrollRunRef[] }> {
  const t = scope.tenantId;
  const rows = await tx.$queryRaw<
    {
      employee_id: string;
      name: string;
      net: string;
      commissions: string;
      adjustments: string;
      tips: string;
      salaries: string;
      employer: string;
    }[]
  >`
    WITH sales AS (
      SELECT ii.employee_id, sum(ii.net_amount) AS net
        FROM invoice_items ii
        JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
       WHERE ii.tenant_id = ${t}::uuid AND i.status <> 'VOID' AND ii.employee_id IS NOT NULL
         AND ii.type <> 'GIFT_VOUCHER'
         AND ${inRange(scope, Prisma.sql`i.business_date`)} ${inBranches(scope, Prisma.sql`i.branch_id`)}
       GROUP BY ii.employee_id
    ), ledger AS (
      SELECT c.employee_id,
             sum(c.amount) FILTER (WHERE c.kind = 'COMMISSION') AS commissions,
             sum(c.amount) FILTER (WHERE c.kind = 'ADJUSTMENT') AS adjustments,
             sum(c.amount) FILTER (WHERE c.kind = 'TIP') AS tips
        FROM commissions c
       WHERE c.tenant_id = ${t}::uuid
         AND ${inRange(scope, Prisma.sql`c.earned_on`)} ${inBranches(scope, Prisma.sql`c.branch_id`)}
       GROUP BY c.employee_id
    ), pay AS (
      SELECT p.employee_id,
             sum(p.gross_pay - p.commission_total - p.tip_total) AS salaries,
             sum(p.employer_contributions) AS employer
        FROM payrolls p
        JOIN payroll_periods pp ON pp.tenant_id = p.tenant_id AND pp.id = p.period_id
       WHERE p.tenant_id = ${t}::uuid AND pp.status IN ('APPROVED', 'LOCKED')
         AND ${inRange(scope, Prisma.sql`pp.end_date`)} ${inBranches(scope, Prisma.sql`p.branch_id`)}
       GROUP BY p.employee_id
    ), people AS (
      SELECT employee_id FROM sales UNION SELECT employee_id FROM ledger UNION SELECT employee_id FROM pay
    )
    SELECT e.id AS employee_id, e.full_name AS name,
           coalesce(s.net, 0)::text AS net,
           coalesce(l.commissions, 0)::text AS commissions,
           coalesce(l.adjustments, 0)::text AS adjustments,
           coalesce(l.tips, 0)::text AS tips,
           coalesce(y.salaries, 0)::text AS salaries,
           coalesce(y.employer, 0)::text AS employer
      FROM people x
      JOIN employees e ON e.tenant_id = ${t}::uuid AND e.id = x.employee_id
      LEFT JOIN sales s ON s.employee_id = x.employee_id
      LEFT JOIN ledger l ON l.employee_id = x.employee_id
      LEFT JOIN pay y ON y.employee_id = x.employee_id
     ORDER BY e.full_name, e.id`;

  const runs = await tx.$queryRaw<
    { id: string; name: string; start: string; end: string; status: PayrollRunRef['status'] }[]
  >`
    SELECT pp.id, pp.name, to_char(pp.start_date, 'YYYY-MM-DD') AS start,
           to_char(pp.end_date, 'YYYY-MM-DD') AS end, pp.status::text AS status
      FROM payroll_periods pp
     WHERE pp.tenant_id = ${t}::uuid AND ${inRange(scope, Prisma.sql`pp.end_date`)}
     ORDER BY pp.start_date`;

  return {
    rows: rows
      .map((r) => {
        const figures = {
          netSales: money(r.net),
          commissions: money(r.commissions),
          adjustments: money(r.adjustments),
          tips: money(r.tips),
          salaries: money(r.salaries),
          employerContributions: money(r.employer),
        };
        return {
          employeeId: r.employee_id,
          name: r.name,
          ...figures,
          totalCost: staffTotalCost(figures),
        };
      })
      .sort((a, b) => Number(b.totalCost) - Number(a.totalCost) || a.name.localeCompare(b.name)),
    runs: runs.map((r) => ({
      id: r.id,
      name: r.name,
      startDate: r.start,
      endDate: r.end,
      status: r.status,
    })),
  };
}

/**
 * Stock on a date, per product and branch: the sum of the movements up to
 * and including that date, valued at the product's current cost (the latest
 * receipt's). Values are rounded per branch and added up from there.
 */
export async function stockValuation(
  tx: Tx,
  scope: Pick<ReportScope, 'tenantId' | 'branchIds'>,
  asOf: string,
): Promise<{
  rows: StockValuationRow[];
  branches: { branchId: string; name: string; value: string }[];
  categories: { name: string | null; value: string }[];
  totalValue: string;
  uncostedProducts: number;
}> {
  const t = scope.tenantId;
  const held = await tx.$queryRaw<
    {
      product_id: string;
      name: string;
      sku: string | null;
      unit: string;
      category: string | null;
      cost: string | null;
      branch_id: string;
      branch_name: string;
      quantity: string;
    }[]
  >`
    SELECT p.id AS product_id, p.name, p.sku, p.unit, c.name AS category, p.cost_price::text AS cost,
           b.id AS branch_id, b.name AS branch_name, trim_scale(sum(m.quantity))::text AS quantity
      FROM stock_movements m
      JOIN products p ON p.tenant_id = m.tenant_id AND p.id = m.product_id
      LEFT JOIN product_categories c ON c.tenant_id = p.tenant_id AND c.id = p.category_id
      JOIN branches b ON b.tenant_id = m.tenant_id AND b.id = m.branch_id
     WHERE m.tenant_id = ${t}::uuid AND m.business_date <= ${asOf}::date
           ${scope.branchIds ? Prisma.sql`AND m.branch_id = ANY(${scope.branchIds}::uuid[])` : Prisma.empty}
     GROUP BY p.id, p.name, p.sku, p.unit, c.name, p.cost_price, b.id, b.name
    HAVING sum(m.quantity) <> 0
     ORDER BY p.name, p.id, b.name`;

  const products = new Map<string, StockValuationRow>();
  const branchValue = new Map<string, { branchId: string; name: string; value: string }>();
  for (const h of held) {
    const value = h.cost ? lineCost(h.quantity, h.cost) : '0.00';
    const row = products.get(h.product_id);
    if (row) {
      row.quantity = sumQuantity([row.quantity, h.quantity]);
      row.value = sumMoney([row.value, value]);
    } else {
      products.set(h.product_id, {
        productId: h.product_id,
        name: h.name,
        sku: h.sku,
        category: h.category,
        unit: h.unit,
        quantity: sumQuantity([h.quantity]),
        unitCost: h.cost ? money(h.cost) : null,
        value,
      });
    }
    const b = branchValue.get(h.branch_id) ?? {
      branchId: h.branch_id,
      name: h.branch_name,
      value: '0.00',
    };
    b.value = sumMoney([b.value, value]);
    branchValue.set(h.branch_id, b);
  }
  const rows = [...products.values()].filter((r) => Number(r.quantity) !== 0);
  const categories = new Map<string | null, string>();
  for (const r of rows)
    categories.set(r.category, sumMoney([categories.get(r.category) ?? '0', r.value]));
  return {
    rows,
    branches: [...branchValue.values()].sort((a, b) => a.name.localeCompare(b.name)),
    categories: [...categories.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => Number(b.value) - Number(a.value)),
    totalValue: sumMoney(rows.map((r) => r.value)),
    uncostedProducts: rows.filter((r) => r.unitCost === null).length,
  };
}

/** Products at or below their reorder level now (as the inventory alert list counts them). */
export async function lowStockCount(
  tx: Tx,
  tenantId: string,
  branchIds: readonly string[],
): Promise<number> {
  if (!branchIds.length) return 0;
  const [row] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n
      FROM unnest(${[...branchIds]}::uuid[]) AS br(id)
      CROSS JOIN products p
      LEFT JOIN stock_balances b
        ON b.tenant_id = p.tenant_id AND b.product_id = p.id AND b.branch_id = br.id
     WHERE p.tenant_id = ${tenantId}::uuid AND p.is_active
       AND COALESCE(b.reorder_level, p.reorder_level) IS NOT NULL
       AND COALESCE(b.quantity, 0) <= COALESCE(b.reorder_level, p.reorder_level)`;
  return row?.n ?? 0;
}

/** Packages, memberships, gift vouchers and points: sold in the range, owed now. */
export async function clientBenefits(tx: Tx, scope: ReportScope, today: string) {
  const t = scope.tenantId;
  const [packages] = await tx.$queryRaw<{ sold: number; value: string }[]>`
    SELECT count(*)::int AS sold, coalesce(sum(cp.price), 0)::text AS value
      FROM customer_packages cp
     WHERE cp.tenant_id = ${t}::uuid AND cp.status IN ('ACTIVE', 'CANCELLED')
       AND ${inRange(scope, Prisma.sql`cp.purchased_on`)} ${inBranches(scope, Prisma.sql`cp.branch_id`)}`;
  const [used] = await tx.$queryRaw<{ n: number }[]>`
    SELECT coalesce(sum(u.quantity), 0)::int AS n
      FROM package_usages u
      JOIN invoices i ON i.tenant_id = u.tenant_id AND i.id = u.invoice_id
     WHERE u.tenant_id = ${t}::uuid
       AND ${inRange(scope, Prisma.sql`u.business_date`)} ${inBranches(scope, Prisma.sql`i.branch_id`)}`;
  const open = await tx.$queryRaw<{ price: string; total: number; left: number }[]>`
    SELECT cp.price::text AS price, sum(it.quantity)::int AS total, sum(it.quantity - it.used)::int AS left
      FROM customer_packages cp
      JOIN customer_package_items it ON it.tenant_id = cp.tenant_id AND it.customer_package_id = cp.id
     WHERE cp.tenant_id = ${t}::uuid AND cp.status = 'ACTIVE'
       AND (cp.expires_on IS NULL OR cp.expires_on >= ${today}::date)
       ${inBranches(scope, Prisma.sql`cp.branch_id`)}
     GROUP BY cp.id, cp.price`;
  const [memberships] = await tx.$queryRaw<{ sold: number; value: string }[]>`
    SELECT count(*)::int AS sold, coalesce(sum(cm.price), 0)::text AS value
      FROM customer_memberships cm
      JOIN invoices i ON i.tenant_id = cm.tenant_id AND i.id = cm.invoice_id
     WHERE cm.tenant_id = ${t}::uuid AND cm.status IN ('ACTIVE', 'CANCELLED')
       AND ${inRange(scope, Prisma.sql`i.business_date`)} ${inBranches(scope, Prisma.sql`cm.branch_id`)}`;
  const [activeMemberships] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM customer_memberships cm
     WHERE cm.tenant_id = ${t}::uuid AND cm.status = 'ACTIVE'
       AND cm.starts_on <= ${today}::date AND cm.ends_on >= ${today}::date
       ${inBranches(scope, Prisma.sql`cm.branch_id`)}`;
  const [vouchers] = await tx.$queryRaw<{ sold: number; value: string }[]>`
    SELECT count(*)::int AS sold, coalesce(sum(ii.line_total), 0)::text AS value
      FROM invoice_items ii
      JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
     WHERE ii.tenant_id = ${t}::uuid AND ii.type = 'GIFT_VOUCHER' AND i.status <> 'VOID'
       AND ${inRange(scope, Prisma.sql`i.business_date`)} ${inBranches(scope, Prisma.sql`i.branch_id`)}`;
  const [redeemed] = await tx.$queryRaw<{ amount: string }[]>`
    SELECT coalesce(sum(CASE WHEN p.kind = 'PAYMENT' THEN p.amount ELSE -p.amount END), 0)::text AS amount
      FROM payments p
     WHERE p.tenant_id = ${t}::uuid AND p.method_type = 'GIFT_VOUCHER'
       AND ${inRange(scope, Prisma.sql`p.business_date`)} ${inBranches(scope, Prisma.sql`p.branch_id`)}`;
  const [outstanding] = await tx.$queryRaw<{ amount: string }[]>`
    SELECT coalesce(sum(g.balance), 0)::text AS amount
      FROM gift_vouchers g
     WHERE g.tenant_id = ${t}::uuid AND g.status = 'ACTIVE'
       AND (g.expires_on IS NULL OR g.expires_on >= ${today}::date)
       ${inBranches(scope, Prisma.sql`g.branch_id`)}`;
  const [points] = await tx.$queryRaw<{ earned: number; redeemed: number }[]>`
    SELECT coalesce(sum(l.points) FILTER (WHERE l.type = 'EARN'), 0)::int AS earned,
           coalesce(-sum(l.points) FILTER (WHERE l.type = 'REDEEM'), 0)::int AS redeemed
      FROM loyalty_transactions l
     WHERE l.tenant_id = ${t}::uuid
       AND ${inRange(scope, Prisma.sql`l.business_date`)} ${inBranches(scope, Prisma.sql`l.branch_id`)}`;
  let balance: { points: number; value: string } | null = null;
  if (!scope.branchIds) {
    const [b] = await tx.$queryRaw<{ points: number; value: string | null }[]>`
      SELECT coalesce(sum(l.points), 0)::int AS points,
             (coalesce(sum(l.points), 0) * (SELECT point_value FROM loyalty_programs WHERE tenant_id = ${t}::uuid))::text AS value
        FROM loyalty_transactions l WHERE l.tenant_id = ${t}::uuid`;
    balance = { points: b?.points ?? 0, value: money(b?.value) };
  }

  // A package's unused sessions at their share of its price (rounded per package).
  const valueLeft = fromCents(
    open.reduce((sum, o) => {
      if (o.total <= 0) return sum;
      const total = BigInt(o.total);
      // price × left ÷ total, rounded half up to the cent.
      return sum + (toCents(money(o.price)) * BigInt(o.left) * 2n + total) / (2n * total);
    }, 0n),
  );

  return {
    packages: {
      sold: packages?.sold ?? 0,
      soldValue: money(packages?.value),
      sessionsUsed: used?.n ?? 0,
      active: open.length,
      sessionsLeft: open.reduce((n, o) => n + o.left, 0),
      valueLeft,
    },
    memberships: {
      sold: memberships?.sold ?? 0,
      soldValue: money(memberships?.value),
      activeNow: activeMemberships?.n ?? 0,
    },
    giftVouchers: {
      sold: vouchers?.sold ?? 0,
      soldValue: money(vouchers?.value),
      redeemed: money(redeemed?.amount),
      outstanding: money(outstanding?.amount),
    },
    loyalty: {
      pointsEarned: points?.earned ?? 0,
      pointsRedeemed: points?.redeemed ?? 0,
      pointsBalance: balance?.points ?? null,
      balanceValue: balance?.value ?? null,
    },
  };
}
