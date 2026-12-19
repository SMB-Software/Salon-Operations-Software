import { ApiPropertyOptional } from '@nestjs/swagger';
import type { PlatformTenant, TenantStatus } from '@salon/shared';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { trim } from '../../../common/validation/transforms.js';

const SORTABLE = ['name', 'createdAt'] as const;
const STATUSES = ['ACTIVE', 'SUSPENDED', 'CLOSED'] as const;

export class ListPlatformTenantsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SORTABLE, default: 'createdAt' })
  @IsOptional()
  @IsIn(SORTABLE)
  sort: (typeof SORTABLE)[number] = 'createdAt';

  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: TenantStatus;
}

export class SuspendTenantDto {
  /** Shown to platform staff only; not to the business. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;
}

class OwnerDto {
  fullName: string;
  email: string;
}

export class PlatformTenantResponseDto implements PlatformTenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  statusReason: string | null;
  statusChangedAt: string | null;
  countryCode: string;
  currencyCode: string;
  memberCount: number;
  branchCount: number;
  owners: OwnerDto[];
  createdAt: string;
}
