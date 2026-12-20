import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  COMMISSION_CALC_TYPES,
  COMMISSION_ITEM_TYPES,
  COMMISSION_KINDS,
  type CommissionCalcType,
  type CommissionEntry,
  type CommissionItemType,
  type CommissionKind,
  type CommissionRule,
  type CommissionStatement,
  type CommissionSummary,
  type CommissionSummaryRow,
  type CommissionTier,
  type CommissionTotals,
  isMoney,
  isRate,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateBy,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import { IsLocalDate, IsMoney } from '../../../common/validation/operations.validators.js';
import { trim } from '../../../common/validation/transforms.js';

/** A percentage 0–100 with up to 4 decimals, as a string ("10", "12.5"). */
export const IsRate = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isRate',
      validator: {
        validate: (value: unknown) => isRate(value),
        defaultMessage: () => '$property must be a percentage from 0 to 100, as a string ("10")',
      },
    },
    options,
  );

/** A positive amount ("0.01" or more). */
export const IsPositiveMoney = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isPositiveMoney',
      validator: {
        validate: (value: unknown) => isMoney(value) && Number(value) > 0,
        defaultMessage: () => '$property must be an amount above zero, as a string ("2500.00")',
      },
    },
    options,
  );

/** A non-zero amount that may be negative ("-500", "1250.50"). */
const IsSignedMoney = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isSignedMoney',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          /^-?\d{1,12}(\.\d{1,2})?$/.test(value) &&
          Number(value) !== 0,
        defaultMessage: () =>
          '$property must be a non-zero amount with at most 2 decimals, as a string ("-500.00")',
      },
    },
    options,
  );

// =============================================================================
// Rules
// =============================================================================

export class CommissionTierDto implements CommissionTier {
  /** Month-to-date commissionable sales from which `rate` applies. */
  @ApiProperty({ example: '100000' })
  @IsPositiveMoney()
  fromAmount: string;

  @ApiProperty({ example: '12' })
  @IsRate()
  rate: string;
}

export class CreateCommissionRuleDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiProperty({ enum: COMMISSION_ITEM_TYPES })
  @IsIn(COMMISSION_ITEM_TYPES)
  itemType: CommissionItemType;

  /** Null or absent = everyone. */
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  employeeId?: string | null;

  /** At most one of service and category; SERVICE rules only. */
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  serviceId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiProperty({ enum: COMMISSION_CALC_TYPES })
  @IsIn(COMMISSION_CALC_TYPES)
  calcType: CommissionCalcType;

  /** PERCENT: percentage of the net amount (below the first tier). */
  @ApiPropertyOptional({ example: '10', nullable: true })
  @IsOptional()
  @IsRate()
  rate?: string | null;

  /** FIXED: amount per unit. */
  @ApiPropertyOptional({ example: '300.00', nullable: true })
  @IsOptional()
  @IsMoney()
  fixedAmount?: string | null;

  /** PERCENT only: higher rates from month-to-date sales thresholds. */
  @ApiPropertyOptional({ type: [CommissionTierDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CommissionTierDto)
  tiers?: CommissionTierDto[];

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCommissionRuleDto extends PartialType(CreateCommissionRuleDto) {}

// =============================================================================
// Ledger
// =============================================================================

export class CommissionRangeQuery {
  /** First local date (YYYY-MM-DD). */
  @IsLocalDate()
  from: string;

  /** Last local date, at most 31 days after `from`. */
  @IsLocalDate()
  to: string;

  /** Omit for every branch the user can access. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class CommissionStatementQuery extends CommissionRangeQuery {
  /** The staff member (commissions.view). Omit for your own statement. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string;
}

export class CreateCommissionAdjustmentDto {
  @IsUUID()
  employeeId: string;

  /** Positive pays more, negative takes back. */
  @ApiProperty({ example: '-500.00' })
  @IsSignedMoney()
  amount: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

// =============================================================================
// Responses
// =============================================================================

class NamedRefDto {
  id: string;
  name: string;
}

class EmployeeRefDto {
  id: string;
  fullName: string;
}

export class CommissionRuleResponseDto implements CommissionRule {
  id: string;
  name: string;
  @ApiProperty({ enum: COMMISSION_ITEM_TYPES })
  itemType: CommissionItemType;
  employee: EmployeeRefDto | null;
  service: NamedRefDto | null;
  category: NamedRefDto | null;
  @ApiProperty({ enum: COMMISSION_CALC_TYPES })
  calcType: CommissionCalcType;
  rate: string | null;
  fixedAmount: string | null;
  tiers: CommissionTierDto[];
  isActive: boolean;
  specificity: number;
  createdAt: string;
  updatedAt: string;
}

class CommissionRuleSnapshotDto {
  id: string | null;
  name: string | null;
  @ApiProperty({ enum: COMMISSION_CALC_TYPES, nullable: true })
  calcType: CommissionCalcType | null;
  rate: string | null;
  fixedAmount: string | null;
  tiered: boolean;
}

class InvoiceRefDto {
  id: string;
  number: string;
}

class ActorDto {
  userId: string | null;
  name: string | null;
}

export class CommissionEntryResponseDto implements CommissionEntry {
  id: string;
  @ApiProperty({ enum: COMMISSION_KINDS })
  kind: CommissionKind;
  employeeId: string;
  employeeName: string;
  branchId: string;
  earnedOn: string;
  amount: string;
  baseAmount: string;
  rule: CommissionRuleSnapshotDto | null;
  invoice: InvoiceRefDto | null;
  creditNoteId: string | null;
  description: string;
  reversesId: string | null;
  settledPayrollId: string | null;
  createdBy: ActorDto;
  createdAt: string;
}

export class CommissionTotalsDto implements CommissionTotals {
  sales: string;
  commission: string;
  tips: string;
  adjustments: string;
  total: string;
}

class StatementEmployeeDto {
  id: string;
  fullName: string;
  jobTitle: string | null;
}

export class CommissionStatementResponseDto implements CommissionStatement {
  employee: StatementEmployeeDto;
  from: string;
  to: string;
  currencyCode: string;
  totals: CommissionTotalsDto;
  unsettled: string;
  entries: CommissionEntryResponseDto[];
}

export class CommissionSummaryRowDto extends CommissionTotalsDto implements CommissionSummaryRow {
  employeeId: string;
  employeeName: string;
}

export class CommissionSummaryResponseDto implements CommissionSummary {
  branchId: string | null;
  from: string;
  to: string;
  currencyCode: string;
  rows: CommissionSummaryRowDto[];
  totals: CommissionTotalsDto;
}
