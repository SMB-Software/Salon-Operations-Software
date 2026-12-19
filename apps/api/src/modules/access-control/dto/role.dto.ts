import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import type { Role } from '@salon/shared';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TENANT_PERMISSION_KEYS } from '../tenant-permissions.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateRoleDto {
  /** Display name, unique within the business. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  description?: string | null;

  /** Tenant permission keys (GET /permissions). */
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(200)
  @IsIn(TENANT_PERMISSION_KEYS, { each: true })
  permissions: string[];
}

export class UpdateRoleDto extends PartialType(CreateRoleDto) {}

export class RoleResponseDto implements Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isOwner: boolean;
  permissions: string[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export class PermissionResponseDto {
  key: string;
  description: string;
  group: string;
}
