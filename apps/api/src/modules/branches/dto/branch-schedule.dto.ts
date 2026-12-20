import { ApiPropertyOptional } from '@nestjs/swagger';
import type { BranchClosure, BranchSchedule, BusinessHours } from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsLocalDate, IsMinuteOfDay } from '../../../common/validation/operations.validators.js';
import { trimToNull } from '../../../common/validation/transforms.js';

export class BusinessHoursDto {
  /** ISO weekday: 1 = Monday … 7 = Sunday. */
  @IsInt()
  @Min(1)
  @Max(7)
  weekday: number;

  /** Minutes after local midnight, e.g. 540 = 09:00. */
  @IsMinuteOfDay()
  openMinute: number;

  @IsMinuteOfDay()
  closeMinute: number;
}

export class SetBusinessHoursDto {
  /** The full week: weekdays left out are closed. An empty list clears the hours. */
  @IsArray()
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => BusinessHoursDto)
  hours: BusinessHoursDto[];
}

export class CreateClosureDto {
  @IsLocalDate()
  date: string;

  @ApiPropertyOptional({ example: 'Poya day' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  reason?: string | null;
}

export class BranchScheduleResponseDto implements BranchSchedule {
  branchId: string;
  timezone: string;
  hours: BusinessHours[];
  closures: BranchClosure[];
}

export class BranchClosureResponseDto implements BranchClosure {
  id: string;
  date: string;
  reason: string | null;
}
