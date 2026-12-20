import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  CUSTOMER_PACKAGE_STATUSES,
  type CustomerPackage,
  type CustomerPackageDetail,
  type CustomerPackageItem,
  type CustomerPackageStatus,
  type CustomerSummary,
  type PackageServiceLine,
  type PackageUsage,
  type ServicePackage,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMoney } from '../../../common/validation/operations.validators.js';
import { queryBoolean, trim, trimToNull } from '../../../common/validation/transforms.js';

// =============================================================================
// Catalogue
// =============================================================================

export class PackageServiceDto {
  @IsUUID()
  serviceId: string;

  /** Sessions of this service in the package. */
  @ApiProperty({ minimum: 1, maximum: 999, example: 5 })
  @IsInt()
  @Min(1)
  @Max(999)
  quantity: number;
}

export class CreatePackageDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiProperty({ example: '10000.00' })
  @IsMoney()
  price: string;

  /** Days it can be used, the day of purchase included. Null or absent: no expiry. */
  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 3650, example: 90 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  validityDays?: number | null;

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

  @ApiProperty({ type: [PackageServiceDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PackageServiceDto)
  services: PackageServiceDto[];
}

/** Changes apply to packages sold from now on; packages already sold keep what they were sold with. */
export class UpdatePackageDto extends PartialType(CreatePackageDto) {}

export class ListPackagesQuery {
  /** Only packages that can be sold now. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  active?: boolean;
}

// =============================================================================
// Clients' packages
// =============================================================================

export class ListCustomerPackagesQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ enum: CUSTOMER_PACKAGE_STATUSES })
  @IsOptional()
  @IsIn(CUSTOMER_PACKAGE_STATUSES)
  status?: CustomerPackageStatus;

  /** Only packages usable today (active, not expired, sessions left): the till's list. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  usable?: boolean;
}

export class ExtendPackageDto {
  /** The new last day it can be used; null for no expiry. Never earlier than today. */
  @ApiProperty({ nullable: true, example: '2027-06-30' })
  @IsOptional()
  @IsLocalDate()
  expiresOn: string | null;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

export class CancelHoldingDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

// =============================================================================
// Responses
// =============================================================================

export class ServicePackageResponseDto implements ServicePackage {
  id: string;
  name: string;
  description: string | null;
  price: string;
  validityDays: number | null;
  isActive: boolean;
  sortOrder: number;
  @ApiProperty({ type: [Object], description: 'Services and sessions included.' })
  services: PackageServiceLine[];
  createdAt: string;
  updatedAt: string;
}

export class CustomerPackageResponseDto implements CustomerPackage {
  id: string;
  packageId: string;
  name: string;
  price: string;
  status: CustomerPackageStatus;
  @ApiProperty({ type: Object })
  customer: CustomerSummary;
  branchId: string;
  purchasedOn: string;
  expiresOn: string | null;
  usable: boolean;
  expired: boolean;
  @ApiProperty({ type: Object })
  soldInvoice: { id: string; number: string };
  @ApiProperty({ type: [Object], description: 'Sessions bought, used and left per service.' })
  items: CustomerPackageItem[];
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export class CustomerPackageDetailResponseDto
  extends CustomerPackageResponseDto
  implements CustomerPackageDetail
{
  @ApiProperty({ type: [Object], description: 'Sessions used and given back, oldest first.' })
  usages: PackageUsage[];
}
