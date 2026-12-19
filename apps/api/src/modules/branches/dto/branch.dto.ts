import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import type { Branch, BranchSettings, BranchStatus } from '@salon/shared';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsTimeZone,
  Matches,
  MaxLength,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import {
  E164_MESSAGE,
  E164_PATTERN,
  lowerTrim,
  trim,
  trimToNull,
  upperTrim,
  upperTrimToNull,
} from '../../../common/validation/transforms.js';

/** Percentage with up to 4 decimals, 0–100 (NUMERIC(7,4)). */
@ValidatorConstraint({ name: 'percentage' })
export class PercentageConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value !== 'string' || !/^\d{1,3}(\.\d{1,4})?$/.test(value)) return false;
    const n = Number(value);
    return n >= 0 && n <= 100;
  }
  defaultMessage(): string {
    return '$property must be a percentage between 0 and 100 with at most 4 decimals, as a string';
  }
}

export class CreateBranchDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  /** Short code used in document numbers (e.g. "COL07"). Uppercase letters, digits, dashes. Can't be changed later. */
  @Transform(upperTrim)
  @IsString()
  @Matches(/^[A-Z0-9-]{1,16}$/, {
    message: 'code must be 1–16 uppercase letters, digits or dashes',
  })
  code: string;

  @ApiPropertyOptional({ example: '+94112345678' })
  @IsOptional()
  @Transform(trimToNull)
  @Matches(E164_PATTERN, { message: E164_MESSAGE })
  phone?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(lowerTrim)
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(200)
  addressLine1?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(200)
  addressLine2?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  city?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  region?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(20)
  postalCode?: string | null;

  /** IANA timezone overriding the business timezone. Null = use the business timezone. */
  @ApiPropertyOptional({ example: 'Asia/Colombo' })
  @IsOptional()
  @Transform(trimToNull)
  @IsTimeZone()
  timezone?: string | null;
}

/** The code is part of document numbers, so it is fixed after creation. */
export class UpdateBranchDto extends PartialType(OmitType(CreateBranchDto, ['code'] as const)) {}

const SORTABLE = ['name', 'code', 'createdAt'] as const;

export class ListBranchesQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SORTABLE, default: 'name' })
  @IsOptional()
  @IsIn(SORTABLE)
  sort: (typeof SORTABLE)[number] = 'name';

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: BranchStatus;
}

export class UpdateBranchSettingsDto {
  /** Overrides the business invoice prefix. Null = inherit. */
  @ApiPropertyOptional({ example: 'COL' })
  @IsOptional()
  @Transform(upperTrimToNull)
  @Matches(/^[A-Z0-9-]{1,10}$/, {
    message: 'invoicePrefix must be 1–10 uppercase letters, digits or dashes',
  })
  invoicePrefix?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  invoiceFooter?: string | null;

  /** Percentage as a string, e.g. "10" or "12.5". Null = inherit. */
  @ApiPropertyOptional({ example: '10' })
  @IsOptional()
  @Validate(PercentageConstraint)
  serviceChargeRate?: string | null;
}

export class BranchResponseDto implements Branch {
  id: string;
  name: string;
  code: string;
  status: BranchStatus;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  timezone: string | null;
  createdAt: string;
  updatedAt: string;
}

export class BranchSettingsResponseDto implements BranchSettings {
  branchId: string;
  invoicePrefix: string | null;
  invoiceFooter: string | null;
  serviceChargeRate: string | null;
  updatedAt: string | null;
}
