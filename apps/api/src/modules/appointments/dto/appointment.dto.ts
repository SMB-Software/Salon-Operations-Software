import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  APPOINTMENT_SOURCES,
  APPOINTMENT_STATUSES,
  type Appointment,
  type AppointmentCustomer,
  type AppointmentLine,
  type AppointmentSource,
  type AppointmentStatus,
  type AppointmentStatusChange,
  type AvailabilitySlot,
  type AvailabilitySlotItem,
  type BusinessHours,
  type CalendarEmployee,
  type CalendarResponse,
  type CustomerVisitStats,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate } from '../../../common/validation/operations.validators.js';
import { trimToNull } from '../../../common/validation/transforms.js';

/** A service at a time with a person. Duration and price come from the catalogue. */
export class AppointmentItemDto {
  @IsUUID()
  serviceId: string;

  @IsUUID()
  employeeId: string;

  /** Leave out to let the API pick a free resource when the service needs one. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  resourceId?: string | null;

  /** Start instant, ISO 8601 with offset. */
  @IsISO8601({ strict: true })
  startsAt: string;
}

class AppointmentContentDto {
  /** Leave out for a walk-in without a profile (then guestName is required). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  guestName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  /**
   * Book even outside opening hours or the employee's roster (the front desk
   * decided so). Overlapping bookings are refused regardless.
   */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowOutsideAvailability?: boolean;
}

export class CreateAppointmentDto extends AppointmentContentDto {
  @IsUUID()
  branchId: string;

  /** WALK_IN books and checks in at once. */
  @ApiPropertyOptional({ enum: APPOINTMENT_SOURCES, default: 'FRONT_DESK' })
  @IsOptional()
  @IsIn(APPOINTMENT_SOURCES)
  source?: AppointmentSource;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AppointmentItemDto)
  items: AppointmentItemDto[];
}

export class UpdateAppointmentDto extends AppointmentContentDto {
  /** The `updatedAt` you last saw; 409 STALE_APPOINTMENT if it changed since. */
  @IsISO8601({ strict: true })
  expectedUpdatedAt: string;

  /** Replaces every line when given (booked, confirmed or checked-in appointments only). */
  @ApiPropertyOptional({ type: [AppointmentItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AppointmentItemDto)
  items?: AppointmentItemDto[];
}

/** Drag on the calendar: move the whole appointment, optionally to another person. */
export class RescheduleAppointmentDto {
  @IsISO8601({ strict: true })
  expectedUpdatedAt: string;

  /** New start of the appointment; every line moves by the same amount. */
  @IsISO8601({ strict: true })
  startsAt: string;

  /** With employeeId: the line that was dragged to another person's column. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  lineId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowOutsideAvailability?: boolean;
}

export class CancelAppointmentDto {
  @ApiPropertyOptional({ example: 'Client called to cancel' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  reason?: string | null;
}

const SORTABLE = ['startsAt', 'createdAt'] as const;

export class ListAppointmentsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SORTABLE, default: 'startsAt' })
  @IsOptional()
  @IsIn(SORTABLE)
  sort: (typeof SORTABLE)[number] = 'startsAt';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({ enum: APPOINTMENT_STATUSES, isArray: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value : [value]))
  @IsIn(APPOINTMENT_STATUSES, { each: true })
  status?: AppointmentStatus[];

  /** First local date (business timezone). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  from?: string;

  /** Last local date, inclusive. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  to?: string;
}

export class CalendarQuery {
  @IsUUID()
  branchId: string;

  /** First local date at the branch. */
  @IsLocalDate()
  from: string;

  /** Last local date, inclusive (at most 31 days). */
  @IsLocalDate()
  to: string;
}

export class AvailabilityItemDto {
  @IsUUID()
  serviceId: string;

  /** Leave out for "anyone who performs it". */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string | null;
}

export class AvailabilityQueryDto {
  @IsUUID()
  branchId: string;

  /** Local date at the branch. */
  @IsLocalDate()
  date: string;

  /** Services in the order they are performed, back to back. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AvailabilityItemDto)
  items: AvailabilityItemDto[];
}

// --- Responses ----------------------------------------------------------------------

export class AppointmentLineDto implements AppointmentLine {
  id: string;
  serviceId: string;
  serviceName: string;
  employeeId: string;
  employeeName: string;
  resourceId: string | null;
  resourceName: string | null;
  startsAt: string;
  endsAt: string;
  price: string;
}

export class AppointmentResponseDto implements Appointment {
  id: string;
  branchId: string;
  status: AppointmentStatus;
  source: AppointmentSource;
  startsAt: string;
  endsAt: string;
  customer: AppointmentCustomer | null;
  guestName: string | null;
  notes: string | null;
  cancellationReason: string | null;
  lines: AppointmentLineDto[];
  total: string;
  checkedInAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export class StatusChangeResponseDto implements AppointmentStatusChange {
  id: string;
  fromStatus: AppointmentStatus | null;
  toStatus: AppointmentStatus;
  reason: string | null;
  changedBy: { userId: string | null; name: string | null };
  createdAt: string;
}

export class CalendarResponseDto implements CalendarResponse {
  branchId: string;
  timezone: string;
  from: string;
  to: string;
  businessHours: BusinessHours[];
  closures: string[];
  employees: CalendarEmployee[];
  appointments: AppointmentResponseDto[];
}

export class AvailabilitySlotDto implements AvailabilitySlot {
  startsAt: string;
  endsAt: string;
  items: AvailabilitySlotItem[];
}

export class VisitStatsResponseDto implements CustomerVisitStats {
  visits: number;
  noShows: number;
  cancellations: number;
  lastVisitAt: string | null;
  nextAppointmentAt: string | null;
}
