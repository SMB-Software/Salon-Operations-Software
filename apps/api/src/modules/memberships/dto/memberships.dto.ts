import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  CUSTOMER_MEMBERSHIP_STATUSES,
  type CustomerMembership,
  type CustomerMembershipStatus,
  type CustomerSummary,
  type MembershipPlan,
} from '@salon/shared';
import { Transform } from 'class-transformer';
import {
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
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsRate } from '../../../common/validation/money.validators.js';
import { IsMoney } from '../../../common/validation/operations.validators.js';
import { queryBoolean, trim, trimToNull } from '../../../common/validation/transforms.js';

export class CreateMembershipPlanDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiProperty({ example: '15000.00' })
  @IsMoney()
  price: string;

  @ApiProperty({ minimum: 1, maximum: 120, example: 12 })
  @IsInt()
  @Min(1)
  @Max(120)
  durationMonths: number;

  /** Percentage off services while the membership is current. */
  @ApiProperty({ example: '10' })
  @IsRate()
  discountRate: string;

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

/** Changes apply to memberships sold from now on. */
export class UpdateMembershipPlanDto extends PartialType(CreateMembershipPlanDto) {}

export class ListMembershipPlansQuery {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  active?: boolean;
}

export class ListCustomerMembershipsQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ enum: CUSTOMER_MEMBERSHIP_STATUSES })
  @IsOptional()
  @IsIn(CUSTOMER_MEMBERSHIP_STATUSES)
  status?: CustomerMembershipStatus;

  /** Only memberships whose discount applies today. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  current?: boolean;
}

export class CancelMembershipDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

export class MembershipPlanResponseDto implements MembershipPlan {
  id: string;
  name: string;
  description: string | null;
  price: string;
  durationMonths: number;
  discountRate: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export class CustomerMembershipResponseDto implements CustomerMembership {
  id: string;
  planId: string;
  planName: string;
  price: string;
  discountRate: string;
  status: CustomerMembershipStatus;
  @ApiProperty({ type: Object })
  customer: CustomerSummary;
  branchId: string;
  startsOn: string;
  endsOn: string;
  current: boolean;
  @ApiProperty({ type: Object })
  soldInvoice: { id: string; number: string };
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
}
