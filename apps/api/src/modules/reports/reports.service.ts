import { ForbiddenException, Injectable, type StreamableFile } from '@nestjs/common';
import {
  type ExportFormat,
  localDate,
  MAX_PERIOD_REPORT_DAYS,
  profitAndLoss,
  type ReportInterval,
  reportInterval,
  reportPeriods,
  sumMoney,
  sumProfitAndLossInputs,
  ZERO_PROFIT_AND_LOSS_INPUTS,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { exportSheets } from '../../common/export/file.js';
import type { Sheet } from '../../common/export/table.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type {
  ClientBenefitsReportDto,
  DailySalesQuery,
  DailySalesReportDto,
  DailySalesRowDto,
  ExpenseReportDto,
  PeriodReportQuery,
  ProfitAndLossReportDto,
  SalesReportDto,
  StaffCostReportDto,
  StockValuationQuery,
  StockValuationReportDto,
} from './dto/reports.dto.js';
import {
  clientBenefits,
  expenseBreakdown,
  expensesByCategory,
  profitAndLossInputs,
  staffCosts,
  stockValuation,
} from './finance-queries.js';
import { checkRange, type ReportScope, resolveScope } from './report-scope.js';
import {
  clientBenefitsSheets,
  dailySalesSheets,
  expenseReportSheets,
  profitAndLossSheets,
  salesSheets,
  staffCostSheets,
  stockValuationSheets,
} from './report-sheets.js';
import {
  itemSales,
  paymentMix,
  salesFigures,
  staffSales,
  totalsOf,
  ZERO_FIGURES,
} from './sales-queries.js';

type Tx = TenantTransaction;

/** Longest range of the daily sales report, in days (inclusive). */
export const MAX_REPORT_DAYS = 31;

export type ReportName =
  | 'daily-sales'
  | 'sales'
  | 'profit-and-loss'
  | 'staff-costs'
  | 'stock-valuation'
  | 'expenses'
  | 'client-benefits';

/**
 * Reports (BR-F2): a read model over the sales, compensation, benefits,
 * stock and expense tables, queried live under RLS (ADR-020). Every report
 * is limited to the branches the caller may see (BR-F3) and counts each
 * document on its local business date.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branches: BranchesService,
    private readonly tenants: TenantsService,
    private readonly audit: AuditService,
  ) {}

  dailySales(query: DailySalesQuery): Promise<DailySalesReportDto> {
    checkRange(query.from, query.to, MAX_REPORT_DAYS);
    return this.prisma.withCurrentTenant(async (tx) => {
      const scope = await resolveScope(tx, this.branches, query);
      const byDay = await salesFigures(tx, scope, 'day');
      const days: DailySalesRowDto[] = reportPeriods(scope.from, scope.to, 'day').map((p) => ({
        date: p.key,
        ...(byDay.get(p.key) ?? ZERO_FIGURES),
      }));
      const items = await itemSales(tx, scope);
      return {
        branchId: scope.branchId,
        from: scope.from,
        to: scope.to,
        currencyCode: await this.tenants.currencyCode(tx),
        days,
        totals: totalsOf(days),
        paymentMix: await paymentMix(tx, scope),
        services: items.map((i) => ({
          serviceId: i.type === 'SERVICE' ? i.itemId : null,
          name: i.name,
          quantity: i.quantity,
          netSales: i.netSales,
        })),
        staff: await staffSales(tx, scope),
      };
    });
  }

  sales(query: PeriodReportQuery): Promise<SalesReportDto> {
    checkRange(query.from, query.to, MAX_PERIOD_REPORT_DAYS);
    return this.prisma.withCurrentTenant(async (tx) => {
      const scope = await resolveScope(tx, this.branches, query);
      const interval = reportInterval(scope.from, scope.to);
      const byPeriod = await salesFigures(tx, scope, interval);
      const trend = reportPeriods(scope.from, scope.to, interval).map((p) => ({
        period: p.key,
        ...(byPeriod.get(p.key) ?? ZERO_FIGURES),
      }));
      const byBranch = await salesFigures(tx, scope, 'branch');
      const names = await this.branchNames(tx, [...byBranch.keys()]);
      return {
        branchId: scope.branchId,
        from: scope.from,
        to: scope.to,
        currencyCode: await this.tenants.currencyCode(tx),
        interval,
        totals: totalsOf(trend),
        trend,
        branches: [...byBranch.entries()]
          .map(([branchId, f]) => ({ branchId, name: names.get(branchId) ?? '', ...f }))
          .sort((a, b) => Number(b.netSales) - Number(a.netSales) || a.name.localeCompare(b.name)),
        items: await itemSales(tx, scope),
        staff: await staffSales(tx, scope),
        paymentMix: await paymentMix(tx, scope),
      };
    });
  }

  profitAndLoss(query: PeriodReportQuery): Promise<ProfitAndLossReportDto> {
    checkRange(query.from, query.to, MAX_PERIOD_REPORT_DAYS);
    return this.prisma.withCurrentTenant(async (tx) => {
      const scope = await resolveScope(tx, this.branches, query);
      return this.buildProfitAndLoss(tx, scope, reportInterval(scope.from, scope.to));
    });
  }

  /** The statement in the caller's transaction (the dashboard uses it too). */
  async buildProfitAndLoss(
    tx: Tx,
    scope: ReportScope,
    interval: ReportInterval,
  ): Promise<ProfitAndLossReportDto> {
    const inputs = await profitAndLossInputs(tx, scope, interval);
    const periods = reportPeriods(scope.from, scope.to, interval).map((p) => ({
      period: p.key,
      from: p.from,
      to: p.to,
      ...profitAndLoss(inputs.periods.get(p.key) ?? ZERO_PROFIT_AND_LOSS_INPUTS),
    }));
    const memo = [...inputs.memo.values()];
    const sum = (pick: (m: (typeof memo)[number]) => string) => sumMoney(memo.map(pick));
    return {
      branchId: scope.branchId,
      from: scope.from,
      to: scope.to,
      currencyCode: await this.tenants.currencyCode(tx),
      interval,
      periods,
      total: profitAndLoss(sumProfitAndLossInputs(periods)),
      expensesByCategory: await expensesByCategory(tx, scope),
      memo: {
        taxCollected: sum((m) => m.tax),
        tipsCollected: sum((m) => m.tips),
        giftVouchersSold: sum((m) => m.vouchers),
        collected: sum((m) => m.collected),
      },
      draftPayrollRuns: inputs.draftPayrollRuns,
      uncostedMovements: inputs.uncostedMovements,
    };
  }

  staffCosts(query: PeriodReportQuery): Promise<StaffCostReportDto> {
    checkRange(query.from, query.to, MAX_PERIOD_REPORT_DAYS);
    return this.prisma.withCurrentTenant(async (tx) => {
      const scope = await resolveScope(tx, this.branches, query);
      const { rows, runs } = await staffCosts(tx, scope);
      const sum = (pick: (r: (typeof rows)[number]) => string) => sumMoney(rows.map(pick));
      return {
        branchId: scope.branchId,
        from: scope.from,
        to: scope.to,
        currencyCode: await this.tenants.currencyCode(tx),
        rows,
        totals: {
          netSales: sum((r) => r.netSales),
          commissions: sum((r) => r.commissions),
          adjustments: sum((r) => r.adjustments),
          tips: sum((r) => r.tips),
          salaries: sum((r) => r.salaries),
          employerContributions: sum((r) => r.employerContributions),
          totalCost: sum((r) => r.totalCost),
        },
        payrollRuns: runs,
      };
    });
  }

  stockValuation(query: StockValuationQuery): Promise<StockValuationReportDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const asOf = query.asOf ?? (await this.today(tx, query.branchId));
      const scope = await resolveScope(tx, this.branches, { ...query, from: asOf, to: asOf });
      return {
        branchId: scope.branchId,
        asOf,
        currencyCode: await this.tenants.currencyCode(tx),
        ...(await stockValuation(tx, scope, asOf)),
      };
    });
  }

  expenses(query: PeriodReportQuery): Promise<ExpenseReportDto> {
    checkRange(query.from, query.to, MAX_PERIOD_REPORT_DAYS);
    return this.prisma.withCurrentTenant(async (tx) => {
      const scope = await resolveScope(tx, this.branches, query);
      const interval = reportInterval(scope.from, scope.to);
      const categories = await expensesByCategory(tx, scope);
      const breakdown = await expenseBreakdown(tx, scope, interval);
      return {
        branchId: scope.branchId,
        from: scope.from,
        to: scope.to,
        currencyCode: await this.tenants.currencyCode(tx),
        interval,
        count: categories.reduce((n, c) => n + c.count, 0),
        total: sumMoney(categories.map((c) => c.amount)),
        categories,
        branches: breakdown.branches,
        trend: reportPeriods(scope.from, scope.to, interval).map((p) => ({
          period: p.key,
          amount: breakdown.trend.get(p.key) ?? '0.00',
        })),
        paymentMethods: breakdown.paymentMethods,
      };
    });
  }

  clientBenefits(query: PeriodReportQuery): Promise<ClientBenefitsReportDto> {
    checkRange(query.from, query.to, MAX_PERIOD_REPORT_DAYS);
    return this.prisma.withCurrentTenant(async (tx) => {
      const scope = await resolveScope(tx, this.branches, query);
      return {
        branchId: scope.branchId,
        from: scope.from,
        to: scope.to,
        currencyCode: await this.tenants.currencyCode(tx),
        ...(await clientBenefits(tx, scope, await this.today(tx, query.branchId))),
      };
    });
  }

  // --- Exports (BR-F4): the caller's own view of the report, audited ----------------

  async export(
    name: ReportName,
    query: (DailySalesQuery | PeriodReportQuery | StockValuationQuery) & { format?: ExportFormat },
  ): Promise<StreamableFile> {
    const format = query.format ?? 'csv';
    const { format: _format, ...filters } = query;
    let sheets: Sheet[];
    let fileName: string;
    const range = (q: { from: string; to: string }) => `${q.from}-${q.to}`;
    switch (name) {
      case 'daily-sales':
        sheets = dailySalesSheets(await this.dailySales(filters as DailySalesQuery));
        fileName = `daily-sales-${range(filters as DailySalesQuery)}`;
        break;
      case 'sales':
        sheets = salesSheets(await this.sales(filters as PeriodReportQuery));
        fileName = `sales-${range(filters as PeriodReportQuery)}`;
        break;
      case 'profit-and-loss':
        sheets = profitAndLossSheets(await this.profitAndLoss(filters as PeriodReportQuery));
        fileName = `profit-and-loss-${range(filters as PeriodReportQuery)}`;
        break;
      case 'staff-costs':
        sheets = staffCostSheets(await this.staffCosts(filters as PeriodReportQuery));
        fileName = `staff-costs-${range(filters as PeriodReportQuery)}`;
        break;
      case 'stock-valuation': {
        if (
          !RequestContext.hasPermission('reports.financial.view') &&
          !RequestContext.hasPermission('inventory.view')
        ) {
          throw new ForbiddenException('You do not have permission to do this');
        }
        const report = await this.stockValuation(filters as StockValuationQuery);
        sheets = stockValuationSheets(report);
        fileName = `stock-valuation-${report.asOf}`;
        break;
      }
      case 'expenses':
        sheets = expenseReportSheets(await this.expenses(filters as PeriodReportQuery));
        fileName = `expense-report-${range(filters as PeriodReportQuery)}`;
        break;
      case 'client-benefits':
        sheets = clientBenefitsSheets(await this.clientBenefits(filters as PeriodReportQuery));
        fileName = `client-benefits-${range(filters as PeriodReportQuery)}`;
        break;
    }
    const result = exportSheets(format, fileName, sheets);
    await this.prisma.withCurrentTenant((tx) =>
      this.audit.record(tx, {
        action: 'report.exported',
        entityType: 'report',
        entityId: null,
        metadata: { report: name, format, rows: result.rows, filters: { ...filters } },
      }),
    );
    return result.file;
  }

  // --- Internals --------------------------------------------------------------------

  /** Today at the branch (its time zone) or at the business. */
  async today(tx: Tx, branchId?: string): Promise<string> {
    const zone = branchId
      ? (await this.branches.requireAccessible(tx, branchId)).effectiveTimezone
      : await this.tenants.timezone(tx);
    return localDate(new Date(), zone);
  }

  private async branchNames(tx: Tx, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await tx.branch.findMany({
      where: { tenantId: RequestContext.requireTenantId(), id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((b) => [b.id, b.name]));
  }
}
