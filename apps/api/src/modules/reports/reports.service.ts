import { Injectable } from '@nestjs/common';
import {
  addDays,
  type PaymentMethodType,
  type SalesFigures,
  subtractMoney,
  sumMoney,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { BranchesService } from '../branches/branches.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type { DailySalesQuery, DailySalesReportDto, DailySalesRowDto } from './dto/reports.dto.js';

/** Longest range of one report, in days (inclusive). */
export const MAX_REPORT_DAYS = 31;

interface InvoiceDay {
  date: string;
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

interface MoneyDay {
  date: string;
  amount: string;
}

/**
 * Sales reports (read model over the sales tables; raw SQL, RLS applies).
 *
 * Invoice figures count invoices by their business date and leave voided
 * ones out (a void cancels the sale). Refunds count by the credit note's
 * date, money collected by the payment's date (cash basis: a voided
 * invoice's payment and its reversal both appear, on their own days).
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branches: BranchesService,
    private readonly tenants: TenantsService,
  ) {}

  dailySales(query: DailySalesQuery): Promise<DailySalesReportDto> {
    if (query.to < query.from) {
      throw businessRule('INVALID_RANGE', '"to" must not be before "from"');
    }
    if (addDays(query.from, MAX_REPORT_DAYS - 1) < query.to) {
      throw businessRule('RANGE_TOO_LONG', `A report covers at most ${MAX_REPORT_DAYS} days`);
    }
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      if (query.branchId) await this.branches.requireAccessible(tx, query.branchId);
      const allowed = query.branchId ? [query.branchId] : RequestContext.branchFilter();
      const branchIds = allowed ? [...allowed] : null;
      const branchClause = (column: Prisma.Sql) =>
        branchIds ? Prisma.sql`AND ${column} = ANY(${branchIds}::uuid[])` : Prisma.empty;
      const from = query.from;
      const to = query.to;
      const range = (column: Prisma.Sql) =>
        Prisma.sql`${column} BETWEEN ${from}::date AND ${to}::date`;

      const invoiceDays = await tx.$queryRaw<InvoiceDay[]>`
        WITH lines AS (
          SELECT ii.invoice_id,
                 sum(CASE WHEN ii.type <> 'GIFT_VOUCHER' THEN round(ii.quantity * ii.unit_price, 2) ELSE 0 END) AS gross,
                 sum(CASE WHEN ii.type <> 'GIFT_VOUCHER' THEN ii.net_amount ELSE 0 END) AS net,
                 sum(CASE WHEN ii.type = 'GIFT_VOUCHER' THEN ii.line_total ELSE 0 END) AS vouchers
            FROM invoice_items ii
            JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
           WHERE ii.tenant_id = ${tenantId}::uuid AND ${range(Prisma.sql`i.business_date`)}
                 ${branchClause(Prisma.sql`i.branch_id`)}
           GROUP BY ii.invoice_id
        )
        SELECT to_char(i.business_date, 'YYYY-MM-DD') AS date,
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
         WHERE i.tenant_id = ${tenantId}::uuid AND ${range(Prisma.sql`i.business_date`)}
               ${branchClause(Prisma.sql`i.branch_id`)}
         GROUP BY i.business_date`;

      const refundDays = await tx.$queryRaw<MoneyDay[]>`
        SELECT to_char(c.business_date, 'YYYY-MM-DD') AS date, sum(c.total)::text AS amount
          FROM credit_notes c
         WHERE c.tenant_id = ${tenantId}::uuid AND ${range(Prisma.sql`c.business_date`)}
               ${branchClause(Prisma.sql`c.branch_id`)}
         GROUP BY c.business_date`;

      const collectedDays = await tx.$queryRaw<MoneyDay[]>`
        SELECT to_char(p.business_date, 'YYYY-MM-DD') AS date,
               sum(CASE WHEN p.kind = 'PAYMENT' THEN p.amount ELSE -p.amount END)::text AS amount
          FROM payments p
         WHERE p.tenant_id = ${tenantId}::uuid AND ${range(Prisma.sql`p.business_date`)}
               ${branchClause(Prisma.sql`p.branch_id`)}
         GROUP BY p.business_date`;

      const paymentMix = await tx.$queryRaw<
        {
          method_name: string;
          method_type: PaymentMethodType;
          received: string;
          refunded: string;
        }[]
      >`
        SELECT p.method_name, p.method_type::text AS method_type,
               coalesce(sum(p.amount) FILTER (WHERE p.kind = 'PAYMENT'), 0.00)::text AS received,
               coalesce(sum(p.amount) FILTER (WHERE p.kind = 'REFUND'), 0.00)::text AS refunded
          FROM payments p
         WHERE p.tenant_id = ${tenantId}::uuid AND ${range(Prisma.sql`p.business_date`)}
               ${branchClause(Prisma.sql`p.branch_id`)}
         GROUP BY p.method_name, p.method_type
         ORDER BY sum(CASE WHEN p.kind = 'PAYMENT' THEN p.amount ELSE -p.amount END) DESC, p.method_name`;

      const services = await tx.$queryRaw<
        { service_id: string | null; name: string; quantity: string; net: string }[]
      >`
        SELECT ii.service_id, min(ii.description) AS name,
               trim_scale(sum(ii.quantity))::text AS quantity, sum(ii.net_amount)::text AS net
          FROM invoice_items ii
          JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
         WHERE ii.tenant_id = ${tenantId}::uuid AND i.status <> 'VOID'
               AND ii.type <> 'GIFT_VOUCHER' AND ${range(Prisma.sql`i.business_date`)}
               ${branchClause(Prisma.sql`i.branch_id`)}
         GROUP BY ii.service_id, CASE WHEN ii.service_id IS NULL THEN ii.description END
         ORDER BY sum(ii.net_amount) DESC, name`;

      const staff = await tx.$queryRaw<
        { employee_id: string; name: string; services: number; net: string; tips: string }[]
      >`
        WITH work AS (
          SELECT ii.employee_id, count(*) FILTER (WHERE ii.type = 'SERVICE') AS services,
                 sum(ii.net_amount) AS net
            FROM invoice_items ii
            JOIN invoices i ON i.tenant_id = ii.tenant_id AND i.id = ii.invoice_id
           WHERE ii.tenant_id = ${tenantId}::uuid AND i.status <> 'VOID'
                 AND ii.employee_id IS NOT NULL AND ${range(Prisma.sql`i.business_date`)}
                 ${branchClause(Prisma.sql`i.branch_id`)}
           GROUP BY ii.employee_id
        ), tips AS (
          SELECT t.employee_id, sum(t.amount) AS tips
            FROM invoice_tips t
            JOIN invoices i ON i.tenant_id = t.tenant_id AND i.id = t.invoice_id
           WHERE t.tenant_id = ${tenantId}::uuid AND i.status <> 'VOID'
                 AND ${range(Prisma.sql`i.business_date`)}
                 ${branchClause(Prisma.sql`i.branch_id`)}
           GROUP BY t.employee_id
        )
        SELECT e.id AS employee_id, e.full_name AS name,
               coalesce(w.services, 0)::int AS services,
               coalesce(w.net, 0.00)::text AS net,
               coalesce(t.tips, 0.00)::text AS tips
          FROM work w
          FULL JOIN tips t ON t.employee_id = w.employee_id
          JOIN employees e ON e.tenant_id = ${tenantId}::uuid
                          AND e.id = coalesce(w.employee_id, t.employee_id)
         ORDER BY coalesce(w.net, 0) DESC, e.full_name`;

      const byDate = new Map(invoiceDays.map((d) => [d.date, d]));
      const refunds = new Map(refundDays.map((d) => [d.date, d.amount]));
      const collected = new Map(collectedDays.map((d) => [d.date, d.amount]));
      const days: DailySalesRowDto[] = [];
      for (let date = from; date <= to; date = addDays(date, 1)) {
        const d = byDate.get(date);
        days.push({
          date,
          invoiceCount: d?.invoice_count ?? 0,
          voidCount: d?.void_count ?? 0,
          grossSales: money(d?.gross),
          discounts: money(d?.discounts),
          netSales: money(d?.net),
          serviceCharge: money(d?.service_charge),
          tax: money(d?.tax),
          giftVouchersSold: money(d?.vouchers),
          invoiced: money(d?.invoiced),
          refunds: money(refunds.get(date)),
          tips: money(d?.tips),
          collected: money(collected.get(date)),
        });
      }

      return {
        branchId: query.branchId ?? null,
        from,
        to,
        currencyCode: await this.tenants.currencyCode(tx),
        days,
        totals: totalsOf(days),
        paymentMix: paymentMix.map((m) => ({
          methodName: m.method_name,
          methodType: m.method_type,
          received: money(m.received),
          refunded: money(m.refunded),
          net: subtractMoney(money(m.received), money(m.refunded)),
        })),
        services: services.map((s) => ({
          serviceId: s.service_id,
          name: s.name,
          quantity: s.quantity,
          netSales: money(s.net),
        })),
        staff: staff.map((s) => ({
          employeeId: s.employee_id,
          name: s.name,
          services: s.services,
          netSales: money(s.net),
          tips: money(s.tips),
        })),
      };
    });
  }
}

/** Normalises a SQL decimal string (or nothing) to 2 decimals. */
const money = (value: string | undefined | null): string => sumMoney([value ?? '0']);

function totalsOf(days: readonly SalesFigures[]): SalesFigures {
  const sum = (pick: (d: SalesFigures) => string) => sumMoney(days.map(pick));
  return {
    invoiceCount: days.reduce((n, d) => n + d.invoiceCount, 0),
    voidCount: days.reduce((n, d) => n + d.voidCount, 0),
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
