import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  type AttachmentContentType,
  EXPENSE_PAYMENT_METHODS,
  EXPENSE_STATUSES,
  EXPORT_FORMATS,
  type Expense,
  type ExpenseAttachment,
  type ExpenseCategory,
  type ExpensePaymentMethod,
  type ExpenseStatus,
  type ExpenseTotals,
  type ExportFormat,
  type FileLink,
} from '@salon/shared';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsPositiveMoney } from '../../../common/validation/money.validators.js';
import { IsLocalDate } from '../../../common/validation/operations.validators.js';
import { queryBoolean, trim, trimToNull } from '../../../common/validation/transforms.js';

// --- Categories -----------------------------------------------------------------

export class CreateExpenseCategoryDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateExpenseCategoryDto extends PartialType(CreateExpenseCategoryDto) {}

export class ListExpenseCategoriesQuery {
  /** Only categories that new expenses can use. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  active?: boolean;
}

export class ExpenseCategoryResponseDto implements ExpenseCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

// --- Expenses -------------------------------------------------------------------

export class CreateExpenseDto {
  @IsUUID()
  branchId: string;

  @IsUUID()
  categoryId: string;

  /** Local date the cost belongs to (YYYY-MM-DD); not in the future. */
  @IsLocalDate()
  expenseDate: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  description: string;

  @ApiProperty({ example: '12500.00' })
  @IsPositiveMoney()
  amount: string;

  @ApiPropertyOptional({ enum: EXPENSE_PAYMENT_METHODS, default: 'CASH' })
  @IsOptional()
  @IsIn(EXPENSE_PAYMENT_METHODS)
  paymentMethod?: ExpensePaymentMethod;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  payee?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class UpdateExpenseDto extends PartialType(CreateExpenseDto) {}

export class VoidExpenseDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

/** Filters shared by the list, the totals and the export. */
export class ExpenseFilterQuery {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  to?: string;

  /** Default ACTIVE. */
  @ApiPropertyOptional({ enum: EXPENSE_STATUSES })
  @IsOptional()
  @IsIn(EXPENSE_STATUSES)
  status?: ExpenseStatus;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ListExpensesQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  to?: string;

  @ApiPropertyOptional({ enum: EXPENSE_STATUSES })
  @IsOptional()
  @IsIn(EXPENSE_STATUSES)
  status?: ExpenseStatus;
}

export class ExportExpensesQuery extends ExpenseFilterQuery {
  @ApiPropertyOptional({ enum: EXPORT_FORMATS, default: 'csv' })
  @IsOptional()
  @IsIn(EXPORT_FORMATS)
  format?: ExportFormat;
}

export class ExpenseAttachmentDto implements ExpenseAttachment {
  id: string;
  fileName: string;
  contentType: AttachmentContentType;
  sizeBytes: number;
  uploadedByName: string | null;
  createdAt: string;
}

export class ExpenseResponseDto implements Expense {
  id: string;
  branch: { id: string; name: string };
  category: { id: string; name: string };
  expenseDate: string;
  description: string;
  amount: string;
  paymentMethod: ExpensePaymentMethod;
  payee: string | null;
  reference: string | null;
  notes: string | null;
  status: ExpenseStatus;
  attachments: ExpenseAttachmentDto[];
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  voidedAt: string | null;
  voidedByName: string | null;
  voidReason: string | null;
}

export class ExpenseTotalsDto implements ExpenseTotals {
  count: number;
  amount: string;
}

export class FileLinkDto implements FileLink {
  url: string;
  expiresAt: string;
}
