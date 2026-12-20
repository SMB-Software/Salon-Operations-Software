import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import {
  ADVANCE_STATUSES,
  type AdvanceStatus,
  CONTRIBUTION_KINDS,
  type ContributionKind,
  type ContributionRule,
  type EmployeeAdvance,
  isMonth,
  isRate,
  type Payroll,
  type PayrollEmployee,
  type PayrollItem,
  PAYROLL_ITEM_CATEGORIES,
  PAYROLL_ITEM_TYPES,
  PAYROLL_STATUSES,
  type PayrollItemCategory,
  type PayrollItemType,
  type PayrollRun,
  type PayrollRunSummary,
  type PayrollStatus,
  type PayrollSummary,
  type Payslip,
  SALARY_ITEM_TYPES,
  type SalaryItemType,
  type SalaryStructure,
  type SalaryStructureItem,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMoney } from '../../../common/validation/operations.validators.js';
import { trim, trimToNull } from '../../../common/validation/transforms.js';
import { IsPositiveMoney } from '../../commissions/dto/commissions.dto.js';

/** A month as YYYY-MM. */
const IsMonth = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isMonth',
      validator: {
        validate: (value: unknown) => isMonth(value),
        defaultMessage: () => '$property must be a month in YYYY-MM format',
      },
    },
    options,
  );

/** A percentage above 0 and at most 100, as a string ("8", "12.5"). */
const IsPositiveRate = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isPositiveRate',
      validator: {
        validate: (value: unknown) => isRate(value) && Number(value) > 0,
        defaultMessage: () => '$property must be a percentage above 0 and at most 100 ("8")',
      },
    },
    options,
  );

// =============================================================================
// Salary structures
// =============================================================================

export class SalaryItemDto {
  @ApiProperty({ enum: SALARY_ITEM_TYPES })
  @IsIn(SALARY_ITEM_TYPES)
  type: SalaryItemType;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiProperty({ example: '5000.00' })
  @IsPositiveMoney()
  amount: string;

  /** Counts as statutory earnings (EPF/ETF base). Earnings only. */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  statutory?: boolean;
}

export class CreateSalaryStructureDto {
  @IsUUID()
  employeeId: string;

  /** Applies to payroll periods ending on or after this date. */
  @IsLocalDate()
  effectiveFrom: string;

  /** Monthly basic salary ("0" for commission-only staff). */
  @ApiProperty({ example: '60000.00' })
  @IsMoney()
  basicSalary: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  statutoryApplies?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  notes?: string | null;

  @ApiPropertyOptional({ type: [SalaryItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SalaryItemDto)
  items?: SalaryItemDto[];
}

export class UpdateSalaryStructureDto extends PartialType(
  OmitType(CreateSalaryStructureDto, ['employeeId'] as const),
) {}

export class SalaryStructuresQuery {
  @IsUUID()
  employeeId: string;
}

// =============================================================================
// Statutory contributions
// =============================================================================

export class CreateContributionRuleDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name: string;

  @ApiProperty({ enum: CONTRIBUTION_KINDS })
  @IsIn(CONTRIBUTION_KINDS)
  kind: ContributionKind;

  @ApiProperty({ example: '8' })
  @IsPositiveRate()
  rate: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  includesCommission?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}

export class UpdateContributionRuleDto extends PartialType(CreateContributionRuleDto) {}

// =============================================================================
// Advances
// =============================================================================

export class CreateAdvanceDto {
  @IsUUID()
  employeeId: string;

  @ApiProperty({ example: '20000.00' })
  @IsPositiveMoney()
  amount: string;

  @IsLocalDate()
  issuedOn: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;

  /** Recovered per payroll; omit to recover it all from the next payroll. */
  @ApiPropertyOptional({ example: '5000.00', nullable: true })
  @IsOptional()
  @IsPositiveMoney()
  installmentAmount?: string | null;
}

export class ListAdvancesQuery {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({ enum: ADVANCE_STATUSES })
  @IsOptional()
  @IsIn(ADVANCE_STATUSES)
  status?: AdvanceStatus;
}

// =============================================================================
// Runs
// =============================================================================

export class CreatePayrollRunDto {
  /** The calendar month to pay, e.g. "2026-12". */
  @ApiProperty({ example: '2026-12' })
  @IsMonth()
  month: string;
}

export class ListPayrollRunsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PAYROLL_STATUSES })
  @IsOptional()
  @IsIn(PAYROLL_STATUSES)
  status?: PayrollStatus;
}

const MANUAL_ITEM_TYPES = ['EARNING', 'DEDUCTION'] as const;

export class AddPayrollItemDto {
  @ApiProperty({ enum: MANUAL_ITEM_TYPES })
  @IsIn(MANUAL_ITEM_TYPES)
  type: 'EARNING' | 'DEDUCTION';

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiProperty({ example: '2500.00' })
  @IsPositiveMoney()
  amount: string;

  /** Earnings: counts as statutory earnings (EPF/ETF base). */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  statutory?: boolean;
}

// =============================================================================
// Responses
// =============================================================================

export class SalaryStructureItemResponseDto implements SalaryStructureItem {
  id: string;
  @ApiProperty({ enum: SALARY_ITEM_TYPES })
  type: SalaryItemType;
  name: string;
  amount: string;
  statutory: boolean;
}

export class SalaryStructureResponseDto implements SalaryStructure {
  id: string;
  employeeId: string;
  effectiveFrom: string;
  basicSalary: string;
  statutoryApplies: boolean;
  notes: string | null;
  items: SalaryStructureItemResponseDto[];
  createdAt: string;
  updatedAt: string;
}

export class PayrollEmployeeResponseDto implements PayrollEmployee {
  id: string;
  fullName: string;
  jobTitle: string | null;
  branchId: string;
  status: 'ACTIVE' | 'INACTIVE';
  salary: SalaryStructureResponseDto | null;
  outstandingAdvances: string;
}

export class ContributionRuleResponseDto implements ContributionRule {
  id: string;
  name: string;
  @ApiProperty({ enum: CONTRIBUTION_KINDS })
  kind: ContributionKind;
  rate: string;
  includesCommission: boolean;
  isActive: boolean;
  sortOrder: number;
}

class ActorDto {
  userId: string | null;
  name: string | null;
}

export class AdvanceResponseDto implements EmployeeAdvance {
  id: string;
  employeeId: string;
  employeeName: string;
  amount: string;
  issuedOn: string;
  reason: string;
  installmentAmount: string | null;
  recoveredAmount: string;
  outstanding: string;
  @ApiProperty({ enum: ADVANCE_STATUSES })
  status: AdvanceStatus;
  createdBy: ActorDto;
  createdAt: string;
}

export class PayrollItemResponseDto implements PayrollItem {
  id: string;
  @ApiProperty({ enum: PAYROLL_ITEM_TYPES })
  type: PayrollItemType;
  @ApiProperty({ enum: PAYROLL_ITEM_CATEGORIES })
  category: PayrollItemCategory;
  name: string;
  amount: string;
  rate: string | null;
  baseAmount: string | null;
  advanceId: string | null;
  isManual: boolean;
  statutory: boolean;
}

export class PayrollSummaryResponseDto implements PayrollSummary {
  id: string;
  employeeId: string;
  employeeName: string;
  jobTitle: string | null;
  branchId: string;
  basicSalary: string;
  commissionTotal: string;
  tipTotal: string;
  grossPay: string;
  totalDeductions: string;
  employerContributions: string;
  netPay: string;
}

export class PayrollResponseDto extends PayrollSummaryResponseDto implements Payroll {
  items: PayrollItemResponseDto[];
}

export class PayrollRunSummaryResponseDto implements PayrollRunSummary {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  @ApiProperty({ enum: PAYROLL_STATUSES })
  status: PayrollStatus;
  currencyCode: string;
  employeeCount: number;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  totalEmployer: string;
  calculatedAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  lockedAt: string | null;
  lockedBy: string | null;
  createdAt: string;
}

export class PayrollRunResponseDto extends PayrollRunSummaryResponseDto implements PayrollRun {
  payrolls: PayrollResponseDto[];
}

class PayslipRunDto {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  @ApiProperty({ enum: PAYROLL_STATUSES })
  status: PayrollStatus;
  currencyCode: string;
}

class PayslipBusinessDto {
  name: string;
  legalName: string | null;
  addressLines: string[];
}

export class PayslipResponseDto implements Payslip {
  payroll: PayrollResponseDto;
  run: PayslipRunDto;
  business: PayslipBusinessDto;
  branchName: string | null;
}
