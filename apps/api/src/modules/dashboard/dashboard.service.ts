import { Injectable } from '@nestjs/common';
import { addDays, monthRange, type SalesFigures, type TakingsFigures } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { lowStockCount, stockValuation } from '../reports/finance-queries.js';
import { resolveScope } from '../reports/report-scope.js';
import { ReportsService } from '../reports/reports.service.js';
import {
  itemSales,
  paymentMix,
  salesFigures,
  staffSales,
  totalsOf,
  ZERO_FIGURES,
} from '../reports/sales-queries.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type { DashboardQuery, DashboardSummaryDto } from './dto/dashboard.dto.js';

/** Days in the dashboard's sales trend. */
export const TREND_DAYS = 30;
const TOP = 5;

const takings = (f: SalesFigures): TakingsFigures => ({
  invoiceCount: f.invoiceCount,
  netSales: f.netSales,
  collected: f.collected,
});

/**
 * The dashboard's figures (Phase 7) in one call, for the branch picked in the
 * header or every branch the user can access. Each section is filled only
 * when the caller holds the permission behind it, so nobody receives figures
 * their role can't see: sales (reports.view), finance
 * (reports.financial.view), stock (inventory.view).
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branches: BranchesService,
    private readonly tenants: TenantsService,
    private readonly reports: ReportsService,
  ) {}

  summary(query: DashboardQuery): Promise<DashboardSummaryDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const today = await this.reports.today(tx, query.branchId);
      const month = today.slice(0, 7);
      const monthStart = `${month}-01`;
      const scope = (from: string, to: string) =>
        resolveScope(tx, this.branches, { branchId: query.branchId, from, to });

      let sales: DashboardSummaryDto['sales'] = null;
      if (RequestContext.hasPermission('reports.view')) {
        const trendScope = await scope(addDays(today, -(TREND_DAYS - 1)), today);
        const byDay = await salesFigures(tx, trendScope, 'day');
        const trend = Array.from({ length: TREND_DAYS }, (_, i) => {
          const date = addDays(trendScope.from, i);
          const f = byDay.get(date) ?? ZERO_FIGURES;
          return { date, netSales: f.netSales, collected: f.collected };
        });

        const mtd = await scope(monthStart, today);
        // The same days of last month, cut at its end (31 March → 28 February).
        const previous = monthRange(addDays(monthStart, -1).slice(0, 7));
        const dayOfMonth = Number(today.slice(8, 10));
        const previousTo = addDays(previous.start, dayOfMonth - 1);
        const prev = await scope(
          previous.start,
          previousTo > previous.end ? previous.end : previousTo,
        );

        sales = {
          today: takings(
            (await salesFigures(tx, await scope(today, today), 'all')).get('all') ?? ZERO_FIGURES,
          ),
          monthToDate: takings(totalsOf([...(await salesFigures(tx, mtd, 'all')).values()])),
          previousMonthToDate: takings(
            totalsOf([...(await salesFigures(tx, prev, 'all')).values()]),
          ),
          trend,
          topItems: await itemSales(tx, mtd, TOP),
          topStaff: await staffSales(tx, mtd, TOP),
          paymentMix: await paymentMix(tx, mtd),
        };
      }

      let finance: DashboardSummaryDto['finance'] = null;
      if (RequestContext.hasPermission('reports.financial.view')) {
        const pnl = await this.reports.buildProfitAndLoss(
          tx,
          await scope(monthStart, today),
          'month',
        );
        finance = { month, monthToDate: pnl.total, draftPayrollRuns: pnl.draftPayrollRuns };
      }

      let stock: DashboardSummaryDto['stock'] = null;
      if (RequestContext.hasPermission('inventory.view')) {
        const s = await scope(today, today);
        const branchIds =
          s.branchIds ??
          (
            await tx.branch.findMany({
              where: { deletedAt: null, status: 'ACTIVE' },
              select: { id: true },
            })
          ).map((b) => b.id);
        const valuation = await stockValuation(tx, s, today);
        stock = {
          lowStockCount: await lowStockCount(tx, s.tenantId, branchIds),
          stockValue: valuation.totalValue,
          uncostedProducts: valuation.uncostedProducts,
        };
      }

      return {
        branchId: query.branchId ?? null,
        today,
        currencyCode: await this.tenants.currencyCode(tx),
        sales,
        finance,
        stock,
      };
    });
  }
}
