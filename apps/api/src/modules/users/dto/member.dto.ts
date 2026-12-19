import { ApiPropertyOptional } from '@nestjs/swagger';
import type { Member, MembershipStatus, RoleSummary } from '@salon/shared';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { lowerTrim, trim } from '../../../common/validation/transforms.js';

const SORTABLE = ['name', 'email', 'createdAt'] as const;
const STATUSES = ['INVITED', 'ACTIVE', 'SUSPENDED'] as const;

export class ListMembersQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SORTABLE, default: 'name' })
  @IsOptional()
  @IsIn(SORTABLE)
  sort: (typeof SORTABLE)[number] = 'name';

  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: MembershipStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  roleId?: string;
}

export class InviteMemberDto {
  @Transform(lowerTrim)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  roleIds: string[];

  /** Access to every branch, including future ones. */
  @IsBoolean()
  allBranches: boolean;

  /** Branches the member may act in when allBranches is false. */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  branchIds?: string[];
}

export class UpdateMemberAccessDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  roleIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allBranches?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  branchIds?: string[];
}

export class MemberResponseDto implements Member {
  userId: string;
  email: string;
  fullName: string;
  status: MembershipStatus;
  roles: RoleSummary[];
  allBranches: boolean;
  branches: { id: string; name: string; code: string }[];
  invitedAt: string | null;
  joinedAt: string | null;
  lastLoginAt: string | null;
}
