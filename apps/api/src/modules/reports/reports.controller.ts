import { Controller, Get, Query, type StreamableFile } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import {
  type ClientBenefitsReportDto,
  DailySalesQuery,
  type DailySalesReportDto,
  type ExpenseReportDto,
  ExportDailySalesQuery,
  ExportPeriodReportQuery,
  ExportStockValuationQuery,
  PeriodReportQuery,
  type ProfitAndLossReportDto,
  type SalesReportDto,
  type StaffCostReportDto,
  StockValuationQuery,
  type StockValuationReportDto,
} from './dto/reports.dto.js';
import { ReportsService } from './reports.service.js';

const RANGE_ERRORS = 'INVALID_RANGE, RANGE_TOO_LONG';

/**
 * Reports (BR-F2) and their CSV / Excel exports (BR-F4). An export needs
 * `reports.export` as well as the report's own permission, and is audited.
 */
@ApiTags('Reports')
@ApiBearerAuth('access-token')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('daily-sales')
  @RequirePermissions('reports.view')
  @ApiOperation({
    summary: 'Sales by business date (≤ 31 days): figures per day, payment mix, services, staff',
  })
  @ApiUnprocessableEntityResponse({ description: RANGE_ERRORS })
  dailySales(@Query() query: DailySalesQuery): Promise<DailySalesReportDto> {
    return this.reports.dailySales(query);
  }

  @Get('daily-sales/export')
  @RequirePermissions('reports.view', 'reports.export')
  @ApiOperation({ summary: 'Daily sales as CSV or Excel' })
  exportDailySales(@Query() query: ExportDailySalesQuery): Promise<StreamableFile> {
    return this.reports.export('daily-sales', query);
  }

  @Get('sales')
  @RequirePermissions('reports.view')
  @ApiOperation({
    summary: 'Sales over up to a year: by day or month, branch, item, staff and payment method',
  })
  @ApiUnprocessableEntityResponse({ description: RANGE_ERRORS })
  sales(@Query() query: PeriodReportQuery): Promise<SalesReportDto> {
    return this.reports.sales(query);
  }

  @Get('sales/export')
  @RequirePermissions('reports.view', 'reports.export')
  @ApiOperation({ summary: 'Sales report as CSV or Excel' })
  exportSales(@Query() query: ExportPeriodReportQuery): Promise<StreamableFile> {
    return this.reports.export('sales', query);
  }

  @Get('client-benefits')
  @RequirePermissions('reports.view')
  @ApiOperation({
    summary: 'Packages, memberships, gift vouchers and points: sold, used, owed now',
  })
  @ApiUnprocessableEntityResponse({ description: RANGE_ERRORS })
  clientBenefits(@Query() query: PeriodReportQuery): Promise<ClientBenefitsReportDto> {
    return this.reports.clientBenefits(query);
  }

  @Get('client-benefits/export')
  @RequirePermissions('reports.view', 'reports.export')
  @ApiOperation({ summary: 'Client benefits as CSV or Excel' })
  exportClientBenefits(@Query() query: ExportPeriodReportQuery): Promise<StreamableFile> {
    return this.reports.export('client-benefits', query);
  }

  @Get('profit-and-loss')
  @RequirePermissions('reports.financial.view')
  @ApiOperation({ summary: 'Profit and loss by month (by day up to 62 days), with the total' })
  @ApiUnprocessableEntityResponse({ description: RANGE_ERRORS })
  profitAndLoss(@Query() query: PeriodReportQuery): Promise<ProfitAndLossReportDto> {
    return this.reports.profitAndLoss(query);
  }

  @Get('profit-and-loss/export')
  @RequirePermissions('reports.financial.view', 'reports.export')
  @ApiOperation({ summary: 'Profit and loss as CSV or Excel' })
  exportProfitAndLoss(@Query() query: ExportPeriodReportQuery): Promise<StreamableFile> {
    return this.reports.export('profit-and-loss', query);
  }

  @Get('staff-costs')
  @RequirePermissions('reports.financial.view')
  @ApiOperation({ summary: 'Commissions, tips and payroll per person' })
  @ApiUnprocessableEntityResponse({ description: RANGE_ERRORS })
  staffCosts(@Query() query: PeriodReportQuery): Promise<StaffCostReportDto> {
    return this.reports.staffCosts(query);
  }

  @Get('staff-costs/export')
  @RequirePermissions('reports.financial.view', 'reports.export')
  @ApiOperation({ summary: 'Staff costs as CSV or Excel' })
  exportStaffCosts(@Query() query: ExportPeriodReportQuery): Promise<StreamableFile> {
    return this.reports.export('staff-costs', query);
  }

  @Get('expenses')
  @RequirePermissions('reports.financial.view')
  @ApiOperation({ summary: 'Expenses by category, period, branch and payment method' })
  @ApiUnprocessableEntityResponse({ description: RANGE_ERRORS })
  expenses(@Query() query: PeriodReportQuery): Promise<ExpenseReportDto> {
    return this.reports.expenses(query);
  }

  @Get('expenses/export')
  @RequirePermissions('reports.financial.view', 'reports.export')
  @ApiOperation({ summary: 'Expense report as CSV or Excel' })
  exportExpenses(@Query() query: ExportPeriodReportQuery): Promise<StreamableFile> {
    return this.reports.export('expenses', query);
  }

  @Get('stock-valuation')
  @RequireAnyPermission('reports.financial.view', 'inventory.view')
  @ApiOperation({
    summary: 'Stock held on a date at the latest cost, per product, branch, category',
  })
  stockValuation(@Query() query: StockValuationQuery): Promise<StockValuationReportDto> {
    return this.reports.stockValuation(query);
  }

  @Get('stock-valuation/export')
  // Also needs reports.financial.view or inventory.view (checked by the service).
  @RequirePermissions('reports.export')
  @ApiOperation({ summary: 'Stock valuation as CSV or Excel' })
  exportStockValuation(@Query() query: ExportStockValuationQuery): Promise<StreamableFile> {
    return this.reports.export('stock-valuation', query);
  }
}
