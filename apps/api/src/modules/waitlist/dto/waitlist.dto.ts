import { ApiPropertyOptional } from '@nestjs/swagger';
import { WAITLIST_STATUSES, type WaitlistStatus } from '@salon/shared';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Max, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMinuteOfDay } from '../../../common/validation/operations.validators.js';
import { trimToNull } from '../../../common/validation/transforms.js';

const toArray = ({ value }: { value: unknown }) =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value];

export class ListWaitlistQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'Local date wanted' })
  @IsOptional()
  @IsLocalDate()
  date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({
    enum: WAITLIST_STATUSES,
    isArray: true,
    description: 'Default: open entries',
  })
  @IsOptional()
  @Transform(toArray)
  @IsIn(WAITLIST_STATUSES, { each: true })
  status?: WaitlistStatus[];
}

export class CreateWaitlistEntryDto {
  @IsUUID()
  branchId: string;

  @IsUUID()
  customerId: string;

  @IsUUID()
  serviceId: string;

  @ApiPropertyOptional({ nullable: true, description: 'Leave out for anyone who performs it' })
  @IsOptional()
  @IsUUID()
  employeeId?: string | null;

  @IsLocalDate()
  date: string;

  @ApiPropertyOptional({ nullable: true, description: 'Earliest start, minutes after midnight' })
  @IsOptional()
  @IsMinuteOfDay(15)
  @Max(1425)
  fromMinute?: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Latest start, minutes after midnight' })
  @IsOptional()
  @IsMinuteOfDay(15)
  @Max(1425)
  toMinute?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}
