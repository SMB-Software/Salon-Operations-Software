import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  type AttendanceRecord,
  type Employee,
  type EmployeeStatus,
  LEAVE_TYPES,
  type Leave,
  type LeaveType,
  type RosterDay,
  type RosterEntry,
  type ShiftRule,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMinuteOfDay } from '../../../common/validation/operations.validators.js';
import {
  E164_MESSAGE,
  E164_PATTERN,
  lowerTrim,
  trim,
  trimToNull,
} from '../../../common/validation/transforms.js';

// --- Profiles ---------------------------------------------------------------------

export class CreateEmployeeDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName: string;

  /** Home branch. */
  @IsUUID()
  branchId: string;

  /** Link to a member's login, so they see their own appointments. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string | null;

  @ApiPropertyOptional({ example: 'Senior Stylist' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  jobTitle?: string | null;

  @ApiPropertyOptional({ example: '+94771234567' })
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

  @ApiPropertyOptional({ default: true, description: 'Shown on the calendar and bookable' })
  @IsOptional()
  @IsBoolean()
  bookable?: boolean;

  @ApiPropertyOptional({ example: '2025-04-01' })
  @IsOptional()
  @IsLocalDate()
  hiredOn?: string | null;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;

  /** Services this person performs. Empty: not restricted. Replaces the list when given. */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  serviceIds?: string[];
}

export class UpdateEmployeeDto extends PartialType(CreateEmployeeDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: EmployeeStatus;
}

const SORTABLE = ['fullName', 'sortOrder', 'createdAt'] as const;

export class ListEmployeesQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SORTABLE, default: 'sortOrder' })
  @IsOptional()
  @IsIn(SORTABLE)
  sort: (typeof SORTABLE)[number] = 'sortOrder';

  @ApiPropertyOptional({ description: 'Home branch' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: EmployeeStatus;
}

export class EmployeeResponseDto implements Employee {
  id: string;
  fullName: string;
  branchId: string;
  jobTitle: string | null;
  phone: string | null;
  email: string | null;
  userId: string | null;
  status: EmployeeStatus;
  bookable: boolean;
  hiredOn: string | null;
  sortOrder: number;
  serviceIds: string[];
  createdAt: string;
  updatedAt: string;
}

// --- Roster -----------------------------------------------------------------------

export class ShiftTimeDto {
  @IsUUID()
  branchId: string;

  /** Minutes after local midnight, in 5-minute steps (540 = 09:00). */
  @IsMinuteOfDay()
  startMinute: number;

  @IsMinuteOfDay()
  endMinute: number;
}

export class WeeklyShiftDto extends ShiftTimeDto {
  /** ISO weekday: 1 = Monday … 7 = Sunday. */
  @IsInt()
  @Min(1)
  @Max(7)
  weekday: number;
}

export class SetWeeklyScheduleDto {
  /** The whole regular week. Weekdays left out are days off. */
  @IsArray()
  @ArrayMaxSize(28)
  @ValidateNested({ each: true })
  @Type(() => WeeklyShiftDto)
  shifts: WeeklyShiftDto[];
}

export class SetDatedScheduleDto {
  /** Replaces the weekly pattern on this date. Use leave for a day off. */
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => ShiftTimeDto)
  shifts: ShiftTimeDto[];
}

export class ShiftRuleResponseDto implements ShiftRule {
  id: string;
  branchId: string;
  weekday: number | null;
  date: string | null;
  startMinute: number;
  endMinute: number;
}

export class RosterQuery {
  @IsUUID()
  branchId: string;

  /** First local date (YYYY-MM-DD). */
  @IsLocalDate()
  from: string;

  /** Last local date, inclusive; at most 31 days after `from`. */
  @IsLocalDate()
  to: string;
}

export class RosterDayDto implements RosterDay {
  date: string;
  working: { startsAt: string; endsAt: string }[];
  onLeave: boolean;
}

export class RosterEntryDto implements RosterEntry {
  employee: { id: string; fullName: string; branchId: string };
  days: RosterDayDto[];
}

// --- Leave ------------------------------------------------------------------------

export class CreateLeaveDto {
  @IsIn(LEAVE_TYPES)
  type: LeaveType;

  /** Start instant (ISO 8601 with offset). Full days: local midnight to midnight. */
  @IsISO8601({ strict: true })
  startsAt: string;

  @IsISO8601({ strict: true })
  endsAt: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  reason?: string | null;
}

export class ListLeaveQuery {
  @ApiPropertyOptional({ description: 'Only leave ending after this instant' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;
}

export class LeaveResponseDto implements Leave {
  id: string;
  employeeId: string;
  type: LeaveType;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

// --- Attendance -------------------------------------------------------------------

export class ClockInDto {
  @IsUUID()
  employeeId: string;

  @IsUUID()
  branchId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  note?: string | null;
}

export class ClockOutDto {
  @IsUUID()
  employeeId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  note?: string | null;
}

export class ListAttendanceQuery {
  @IsUUID()
  branchId: string;

  /** Local date at the branch (YYYY-MM-DD). */
  @IsLocalDate()
  date: string;
}

export class AttendanceResponseDto implements AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  branchId: string;
  clockInAt: string;
  clockOutAt: string | null;
  note: string | null;
}
