import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  type DailySalesReport,
  type DailySalesRow,
  type PaymentMethodType,
  type PaymentMixRow,
  type SalesFigures,
  type ServiceSalesRow,
  type StaffSalesRow,
} from '@salon/shared';
import { IsOptional, IsUUID } from 'class-validator';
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
