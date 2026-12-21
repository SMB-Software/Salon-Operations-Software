import {
  type ClientBenefitsReport,
  type DailySalesReport,
  EXPENSE_PAYMENT_METHOD_LABELS,
  type ExpenseReport,
  type PaymentMixRow,
  type ProfitAndLossFigures,
  type ProfitAndLossReport,
  type SalesFigures,
  type SalesReport,
  type StaffCostReport,
  type StaffSalesRow,
  type StockValuationReport,
} from '@salon/shared';
import { type Cell, col, type Column, type Sheet } from '../../common/export/table.js';

/**
 * Each report as the tables of its export (BR-F4). The first sheet is the
 * report's main table; CSV writes the rest as sections below it.
 */

const FIGURE_COLUMNS: [keyof SalesFigures, string][] = [
  ['invoiceCount', 'Invoices'],
  ['voidCount', 'Voided'],
  ['grossSales', 'Gross sales'],
  ['discounts', 'Discounts'],
  ['netSales', 'Net sales'],
  ['serviceCharge', 'Service charge'],
  ['tax', 'Tax'],
  ['giftVouchersSold', 'Gift vouchers sold'],
  ['invoiced', 'Invoiced'],
  ['refunds', 'Refunds'],
  ['tips', 'Tips'],
  ['collected', 'Collected'],
];

const figureColumns = (): Column[] =>
  FIGURE_COLUMNS.map(([key, header]) =>
    col(header, key === 'invoiceCount' || key === 'voidCount' ? 'number' : 'money'),
  );
const figureCells = (f: SalesFigures): Cell[] => FIGURE_COLUMNS.map(([key]) => f[key]);

function paymentSheet(rows: readonly PaymentMixRow[]): Sheet {
  return {
    name: 'Payment methods',
    columns: [
      col('Method'),
      col('Type'),
      col('Received', 'money'),
      col('Paid back', 'money'),
      col('Net', 'money'),
    ],
    rows: rows.map((m) => [m.methodName, m.methodType, m.received, m.refunded, m.net]),
  };
}

function staffSheet(rows: readonly StaffSalesRow[]): Sheet {
  return {
    name: 'Staff',
    columns: [
      col('Name'),
      col('Services', 'number'),
      col('Net sales', 'money'),
      col('Tips', 'money'),
    ],
    rows: rows.map((s) => [s.name, s.services, s.netSales, s.tips]),
  };
}

export function dailySalesSheets(r: DailySalesReport): Sheet[] {
  return [
    {
      name: 'By day',
      columns: [col('Date', 'date'), ...figureColumns()],
      rows: [
        ...r.days.map((d) => [d.date, ...figureCells(d)]),
        ['Total', ...figureCells(r.totals)],
      ],
    },
    paymentSheet(r.paymentMix),
    {
      name: 'Services and items',
      columns: [col('Item'), col('Quantity', 'number'), col('Net sales', 'money')],
      rows: r.services.map((s) => [s.name, s.quantity, s.netSales]),
    },
    staffSheet(r.staff),
  ];
}

export function salesSheets(r: SalesReport): Sheet[] {
  return [
    {
      name: r.interval === 'day' ? 'By day' : 'By month',
      columns: [col(r.interval === 'day' ? 'Date' : 'Month', 'date'), ...figureColumns()],
      rows: [
        ...r.trend.map((d) => [d.period, ...figureCells(d)]),
        ['Total', ...figureCells(r.totals)],
      ],
    },
    {
      name: 'By branch',
      columns: [col('Branch'), ...figureColumns()],
      rows: r.branches.map((b) => [b.name, ...figureCells(b)]),
    },
    {
      name: 'Services and items',
      columns: [col('Type'), col('Item'), col('Quantity', 'number'), col('Net sales', 'money')],
      rows: r.items.map((i) => [i.type, i.name, i.quantity, i.netSales]),
    },
    staffSheet(r.staff),
    paymentSheet(r.paymentMix),
  ];
}

const PNL_LINES: [keyof ProfitAndLossFigures, string][] = [
  ['netSales', 'Net sales'],
  ['refunds', 'Less refunds'],
  ['serviceCharge', 'Service charge'],
  ['revenue', 'Revenue'],
  ['productCost', 'Cost of products sold'],
  ['consumablesCost', 'Products used in services'],
  ['commissions', 'Commissions'],
  ['costOfSales', 'Cost of sales'],
  ['grossProfit', 'Gross profit'],
  ['salaries', 'Salaries and wages'],
  ['employerContributions', 'Employer contributions'],
  ['expenses', 'Expenses'],
  ['stockLosses', 'Stock written off'],
  ['operatingExpenses', 'Operating expenses'],
  ['netProfit', 'Net profit'],
];

export const PROFIT_AND_LOSS_LINES = PNL_LINES;

export function profitAndLossSheets(r: ProfitAndLossReport): Sheet[] {
  return [
    {
      name: 'Profit and loss',
      columns: [
        col('Line'),
        ...r.periods.map((p) => col(p.period, 'money')),
        col('Total', 'money'),
      ],
      rows: PNL_LINES.map(([key, label]) => [label, ...r.periods.map((p) => p[key]), r.total[key]]),
    },
    {
      name: 'Expenses by category',
      columns: [col('Category'), col('Expenses', 'number'), col('Amount', 'money')],
      rows: r.expensesByCategory.map((c) => [c.name, c.count, c.amount]),
    },
    {
      name: 'Not income',
      columns: [col('Item'), col('Amount', 'money')],
      rows: [
        ['Tax collected', r.memo.taxCollected],
        ['Tips collected', r.memo.tipsCollected],
        ['Gift vouchers sold', r.memo.giftVouchersSold],
        ['Money collected', r.memo.collected],
      ],
    },
  ];
}

export function staffCostSheets(r: StaffCostReport): Sheet[] {
  const columns = [
    col('Name'),
    col('Net sales', 'money'),
    col('Commissions', 'money'),
    col('Adjustments', 'money'),
    col('Tips', 'money'),
    col('Salaries', 'money'),
    col('Employer contributions', 'money'),
    col('Total cost', 'money'),
  ];
  const cells = (f: StaffCostReport['totals']): Cell[] => [
    f.netSales,
    f.commissions,
    f.adjustments,
    f.tips,
    f.salaries,
    f.employerContributions,
    f.totalCost,
  ];
  return [
    {
      name: 'Staff costs',
      columns,
      rows: [...r.rows.map((s) => [s.name, ...cells(s)]), ['Total', ...cells(r.totals)]],
    },
    {
      name: 'Payroll runs',
      columns: [col('Run'), col('From', 'date'), col('To', 'date'), col('Status')],
      rows: r.payrollRuns.map((p) => [p.name, p.startDate, p.endDate, p.status]),
    },
  ];
}

export function stockValuationSheets(r: StockValuationReport): Sheet[] {
  return [
    {
      name: 'Stock valuation',
      columns: [
        col('Product'),
        col('SKU'),
        col('Category'),
        col('Unit'),
        col('Quantity', 'number'),
        col('Unit cost', 'money'),
        col('Value', 'money'),
      ],
      rows: [
        ...r.rows.map((p) => [p.name, p.sku, p.category, p.unit, p.quantity, p.unitCost, p.value]),
        ['Total', null, null, null, null, null, r.totalValue],
      ],
    },
    {
      name: 'By branch',
      columns: [col('Branch'), col('Value', 'money')],
      rows: r.branches.map((b) => [b.name, b.value]),
    },
    {
      name: 'By category',
      columns: [col('Category'), col('Value', 'money')],
      rows: r.categories.map((c) => [c.name ?? 'No category', c.value]),
    },
  ];
}

export function expenseReportSheets(r: ExpenseReport): Sheet[] {
  return [
    {
      name: 'By category',
      columns: [col('Category'), col('Expenses', 'number'), col('Amount', 'money')],
      rows: [...r.categories.map((c) => [c.name, c.count, c.amount]), ['Total', r.count, r.total]],
    },
    {
      name: r.interval === 'day' ? 'By day' : 'By month',
      columns: [col(r.interval === 'day' ? 'Date' : 'Month', 'date'), col('Amount', 'money')],
      rows: r.trend.map((t) => [t.period, t.amount]),
    },
    {
      name: 'By branch',
      columns: [col('Branch'), col('Expenses', 'number'), col('Amount', 'money')],
      rows: r.branches.map((b) => [b.name, b.count, b.amount]),
    },
    {
      name: 'By payment method',
      columns: [col('Paid by'), col('Expenses', 'number'), col('Amount', 'money')],
      rows: r.paymentMethods.map((m) => [
        EXPENSE_PAYMENT_METHOD_LABELS[m.paymentMethod],
        m.count,
        m.amount,
      ]),
    },
  ];
}

export function clientBenefitsSheets(r: ClientBenefitsReport): Sheet[] {
  return [
    {
      name: 'Client benefits',
      columns: [col('Measure'), col('Count', 'number'), col('Amount', 'money')],
      rows: [
        ['Packages sold', r.packages.sold, r.packages.soldValue],
        ['Package sessions used', r.packages.sessionsUsed, null],
        ['Active packages: sessions left', r.packages.sessionsLeft, r.packages.valueLeft],
        ['Memberships sold', r.memberships.sold, r.memberships.soldValue],
        ['Memberships active now', r.memberships.activeNow, null],
        ['Gift vouchers sold', r.giftVouchers.sold, r.giftVouchers.soldValue],
        ['Gift vouchers redeemed', null, r.giftVouchers.redeemed],
        ['Gift voucher balances outstanding', null, r.giftVouchers.outstanding],
        ['Points earned', r.loyalty.pointsEarned, null],
        ['Points redeemed', r.loyalty.pointsRedeemed, null],
        ['Points held by clients', r.loyalty.pointsBalance, r.loyalty.balanceValue],
      ],
    },
  ];
}
