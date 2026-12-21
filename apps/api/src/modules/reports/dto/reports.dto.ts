import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import {
  type BranchSalesRow,
  type CategoryAmount,
  type ClientBenefitsReport,
  EXPORT_FORMATS,
  type ExpenseReport,
  type ExportFormat,
  type ItemSalesRow,
  type PayrollRunRef,
  type PeriodSalesRow,
  type ProfitAndLossFigures,
  type ProfitAndLossPeriod,
  type ProfitAndLossReport,
  type ReportInterval,
  type SalesReport,
  type StaffCostFigures,
  type StaffCostReport,
  type StaffCostRow,
  type StockValuationReport,
  type StockValuationRow,
  type DailySalesReport,
  type DailySalesRow,
  type PaymentMethodType,
  type PaymentMixRow,
  type SalesFigures,
  type ServiceSalesRow,
  type StaffSalesRow,
} from '@salon/shared';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { IsLocalDate } from '../../../common/validation/operations.validators.js';

export class DailySalesQuery {
  /** Omit for every branch the user can access. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  /** First business date (YYYY-MM-DD). */
  @IsLocalDate()
  from: string;

  /** Last business date, at most 31 days after `from`. */
  @IsLocalDate()
  to: string;
}

export class SalesFiguresDto implements SalesFigures {
  invoiceCount: number;
  voidCount: number;
  grossSales: string;
  discounts: string;
  netSales: string;
  serviceCharge: string;
  tax: string;
  giftVouchersSold: string;
  invoiced: string;
  refunds: string;
  tips: string;
  collected: string;
}

export class DailySalesRowDto extends SalesFiguresDto implements DailySalesRow {
  date: string;
}

export class PaymentMixRowDto implements PaymentMixRow {
  methodName: string;
  methodType: PaymentMethodType;
  received: string;
  refunded: string;
  net: string;
}

export class ServiceSalesRowDto implements ServiceSalesRow {
  serviceId: string | null;
  name: string;
  quantity: string;
  netSales: string;
}

export class StaffSalesRowDto implements StaffSalesRow {
  employeeId: string;
  name: string;
  services: number;
  netSales: string;
  tips: string;
}

export class DailySalesReportDto implements DailySalesReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  days: DailySalesRowDto[];
  totals: SalesFiguresDto;
  paymentMix: PaymentMixRowDto[];
  services: ServiceSalesRowDto[];
  staff: StaffSalesRowDto[];
}

// --- Phase 7 -------------------------------------------------------------------

/** A period report: up to a year of local business dates. */
export class PeriodReportQuery {
  /** Omit for every branch the user can access. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  /** First business date (YYYY-MM-DD). */
  @IsLocalDate()
  from: string;

  /** Last business date, at most 366 days after `from`. */
  @IsLocalDate()
  to: string;
}

export class StockValuationQuery {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  /** Stock at the end of this local date. Default: today. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  asOf?: string;
}

/** `format` for the export endpoints (default csv). */
export class ExportFormatQuery {
  @ApiPropertyOptional({ enum: EXPORT_FORMATS, default: 'csv' })
  @IsOptional()
  @IsIn(EXPORT_FORMATS)
  format?: ExportFormat;
}

export class ExportDailySalesQuery extends IntersectionType(DailySalesQuery, ExportFormatQuery) {}
export class ExportPeriodReportQuery extends IntersectionType(
  PeriodReportQuery,
  ExportFormatQuery,
) {}
export class ExportStockValuationQuery extends IntersectionType(
  StockValuationQuery,
  ExportFormatQuery,
) {}

export class SalesReportDto implements SalesReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  interval: ReportInterval;
  totals: SalesFiguresDto;
  trend: PeriodSalesRow[];
  branches: BranchSalesRow[];
  items: ItemSalesRow[];
  staff: StaffSalesRowDto[];
  paymentMix: PaymentMixRowDto[];
}

export class ProfitAndLossReportDto implements ProfitAndLossReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  interval: ReportInterval;
  periods: ProfitAndLossPeriod[];
  total: ProfitAndLossFigures;
  expensesByCategory: CategoryAmount[];
  // Indexed types are invisible to the Swagger plugin: name the schema type.
  @ApiProperty({ type: Object })
  memo: ProfitAndLossReport['memo'];
  draftPayrollRuns: number;
  uncostedMovements: number;
}

export class StaffCostReportDto implements StaffCostReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  rows: StaffCostRow[];
  totals: StaffCostFigures;
  payrollRuns: PayrollRunRef[];
}

export class StockValuationReportDto implements StockValuationReport {
  branchId: string | null;
  asOf: string;
  currencyCode: string;
  rows: StockValuationRow[];
  @ApiProperty({ type: [Object] })
  categories: StockValuationReport['categories'];
  @ApiProperty({ type: [Object] })
  branches: StockValuationReport['branches'];
  totalValue: string;
  uncostedProducts: number;
}

export class ExpenseReportDto implements ExpenseReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  interval: ReportInterval;
  count: number;
  total: string;
  categories: CategoryAmount[];
  @ApiProperty({ type: [Object] })
  branches: ExpenseReport['branches'];
  @ApiProperty({ type: [Object] })
  trend: ExpenseReport['trend'];
  @ApiProperty({ type: [Object] })
  paymentMethods: ExpenseReport['paymentMethods'];
}

export class ClientBenefitsReportDto implements ClientBenefitsReport {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  @ApiProperty({ type: Object })
  packages: ClientBenefitsReport['packages'];
  @ApiProperty({ type: Object })
  memberships: ClientBenefitsReport['memberships'];
  @ApiProperty({ type: Object })
  giftVouchers: ClientBenefitsReport['giftVouchers'];
  @ApiProperty({ type: Object })
  loyalty: ClientBenefitsReport['loyalty'];
}
