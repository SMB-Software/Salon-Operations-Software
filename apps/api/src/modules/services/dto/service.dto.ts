import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  RESOURCE_TYPES,
  type Resource,
  type ResourceType,
  type Service,
  type ServiceBranchPrice,
  type ServiceCategory,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsMoney } from '../../../common/validation/operations.validators.js';
import { trim, trimToNull } from '../../../common/validation/transforms.js';

// --- Categories -------------------------------------------------------------------

export class CreateCategoryDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

export class CategoryResponseDto implements ServiceCategory {
  id: string;
  name: string;
  sortOrder: number;
  serviceCount: number;
}

// --- Services ---------------------------------------------------------------------

export class BranchPriceDto {
  @IsUUID()
  branchId: string;

  @ApiPropertyOptional({ example: '3500.00' })
  @IsMoney()
  price: string;

  /** Overrides the standard duration at this branch. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  durationMinutes?: number | null;
}

export class CreateServiceDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  /** 5–720 minutes. */
  @IsInt()
  @Min(5)
  @Max(720)
  durationMinutes: number;

  /** Standard price, e.g. "2500.00". */
  @IsMoney()
  price: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;

  /** Replaces all branch prices when given. */
  @ApiPropertyOptional({ type: [BranchPriceDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => BranchPriceDto)
  branchPrices?: BranchPriceDto[];

  /** Replaces the suggested add-ons when given. */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  addonServiceIds?: string[];

  /** Replaces the usable resources when given. Empty: no resource needed. */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  resourceIds?: string[];
}

export class UpdateServiceDto extends PartialType(CreateServiceDto) {}

const SERVICE_SORTABLE = ['name', 'sortOrder', 'price', 'createdAt'] as const;

export class ListServicesQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SERVICE_SORTABLE, default: 'sortOrder' })
  @IsOptional()
  @IsIn(SERVICE_SORTABLE)
  sort: (typeof SERVICE_SORTABLE)[number] = 'sortOrder';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ enum: ['active', 'inactive', 'all'], default: 'all' })
  @IsOptional()
  @IsIn(['active', 'inactive', 'all'])
  status: 'active' | 'inactive' | 'all' = 'all';
}

export class ServiceResponseDto implements Service {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  durationMinutes: number;
  price: string;
  isActive: boolean;
  sortOrder: number;
  branchPrices: ServiceBranchPrice[];
  addonServiceIds: string[];
  resourceIds: string[];
  createdAt: string;
  updatedAt: string;
}

// --- Resources --------------------------------------------------------------------

export class CreateResourceDto {
  @IsUUID()
  branchId: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsIn(RESOURCE_TYPES)
  type: ResourceType;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** A resource stays at its branch. */
export class UpdateResourceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ enum: RESOURCE_TYPES })
  @IsOptional()
  @IsIn(RESOURCE_TYPES)
  type?: ResourceType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListResourcesQuery {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ResourceResponseDto implements Resource {
  id: string;
  branchId: string;
  name: string;
  type: ResourceType;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
