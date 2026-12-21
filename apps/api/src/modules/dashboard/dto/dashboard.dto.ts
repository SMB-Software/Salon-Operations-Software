import { ApiPropertyOptional } from '@nestjs/swagger';
import type { DashboardSummary } from '@salon/shared';
import { IsOptional, IsUUID } from 'class-validator';

export class DashboardQuery {
  /** Omit for every branch the user can access. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class DashboardSummaryDto implements DashboardSummary {
  branchId: string | null;
  today: string;
  currencyCode: string;
  sales: DashboardSummary['sales'];
  finance: DashboardSummary['finance'];
  stock: DashboardSummary['stock'];
}
