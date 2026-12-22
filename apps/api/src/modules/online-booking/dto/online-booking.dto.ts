import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BOOKING_DEPOSIT_STATUSES,
  type BookingDepositStatus,
  DEPOSIT_MODES,
  type DepositMode,
  ONLINE_BOOKING_LIMITS as LIMITS,
  SUPPORTED_LOCALES,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMinuteOfDay } from '../../../common/validation/operations.validators.js';
import {
  lowerTrim,
  queryBoolean,
  trim,
  trimToNull,
} from '../../../common/validation/transforms.js';
import { ConsentDto } from '../../customers/dto/customer.dto.js';

const toArray = ({ value }: { value: unknown }) =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value];

// =============================================================================
// Settings (staff)
// =============================================================================

export class UpdateOnlineBookingSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ minimum: LIMITS.leadTimeMinutes.min, maximum: LIMITS.leadTimeMinutes.max })
  @IsOptional()
  @IsInt()
  @Min(LIMITS.leadTimeMinutes.min)
  @Max(LIMITS.leadTimeMinutes.max)
  leadTimeMinutes?: number;

  @ApiPropertyOptional({ minimum: LIMITS.horizonDays.min, maximum: LIMITS.horizonDays.max })
  @IsOptional()
  @IsInt()
  @Min(LIMITS.horizonDays.min)
  @Max(LIMITS.horizonDays.max)
  horizonDays?: number;

  @ApiPropertyOptional({
    minimum: LIMITS.cancellationHours.min,
    maximum: LIMITS.cancellationHours.max,
  })
  @IsOptional()
  @IsInt()
  @Min(LIMITS.cancellationHours.min)
  @Max(LIMITS.cancellationHours.max)
  cancellationHours?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowStaffChoice?: boolean;

  @ApiPropertyOptional({ enum: DEPOSIT_MODES })
  @IsOptional()
  @IsIn(DEPOSIT_MODES)
  depositMode?: DepositMode;

  /** FIXED: an amount ("1000.00"); PERCENT: a rate ("25"). Null with NONE. */
  @ApiPropertyOptional({ example: '25', nullable: true })
  @IsOptional()
  @Matches(/^\d{1,10}(\.\d{1,4})?$/, { message: 'depositValue must be a number, as a string' })
  depositValue?: string | null;

  @ApiPropertyOptional({
    minimum: LIMITS.depositHoldMinutes.min,
    maximum: LIMITS.depositHoldMinutes.max,
  })
  @IsOptional()
  @IsInt()
  @Min(LIMITS.depositHoldMinutes.min)
  @Max(LIMITS.depositHoldMinutes.max)
  depositHoldMinutes?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  welcomeMessage?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  policy?: string | null;

  /** The services clients can book online (replaces the list). */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  serviceIds?: string[];
}

// =============================================================================
// Deposits (staff)
// =============================================================================

export class ListDepositsQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: BOOKING_DEPOSIT_STATUSES, isArray: true })
  @IsOptional()
  @Transform(toArray)
  @IsIn(BOOKING_DEPOSIT_STATUSES, { each: true })
  status?: BookingDepositStatus[];

  /** Only paid deposits with something left to use at the till. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  usable?: boolean;
}

export class RefundDepositDto {
  /** The provider's refund id, or how it was paid back. */
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  reference?: string | null;
}

// =============================================================================
// The public booking page (no sign-in)
// =============================================================================

export class PublicCatalogueQuery {
  @IsUUID()
  branchId: string;
}

export class PublicAvailabilityQuery {
  @IsUUID()
  branchId: string;

  @IsLocalDate()
  date: string;

  /** Services in the order they are done, back to back. */
  @ApiProperty({ type: [String] })
  @Transform(toArray)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LIMITS.maxServices)
  @IsUUID('all', { each: true })
  serviceIds: string[];

  /** A chosen person for every service, if the business lets clients choose. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string;
}

export class PublicClientDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  fullName: string;

  /** As typed; the business's country decides how a local number is read. */
  @Transform(trim)
  @IsString()
  @MinLength(7)
  @MaxLength(20)
  phone: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(lowerTrim)
  @Transform(({ value }: { value: unknown }) => (value === '' ? null : value))
  @IsEmail()
  @MaxLength(254)
  email?: string | null;
}

export class PublicConsentDto {
  /** Booking confirmations and reminders. */
  @ValidateNested()
  @Type(() => ConsentDto)
  reminders: ConsentDto;

  /** Offers and news. */
  @ValidateNested()
  @Type(() => ConsentDto)
  marketing: ConsentDto;
}

export class PublicBookingDto extends PublicAvailabilityQuery {
  @IsISO8601({ strict: true })
  startsAt: string;

  @ValidateNested()
  @Type(() => PublicClientDto)
  client: PublicClientDto;

  @ValidateNested()
  @Type(() => PublicConsentDto)
  consent: PublicConsentDto;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  /** The page's language: messages to a new client use it. */
  @ApiPropertyOptional({ enum: SUPPORTED_LOCALES })
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: string;

  /** Left empty by people; bots fill every field. Never shown. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}

export class PublicWaitlistDto {
  @IsUUID()
  branchId: string;

  @IsUUID()
  serviceId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @IsLocalDate()
  date: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsMinuteOfDay(15)
  @Max(1425)
  fromMinute?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsMinuteOfDay(15)
  @Max(1425)
  toMinute?: number | null;

  @ValidateNested()
  @Type(() => PublicClientDto)
  client: PublicClientDto;

  @ValidateNested()
  @Type(() => PublicConsentDto)
  consent: PublicConsentDto;

  @ApiPropertyOptional({ enum: SUPPORTED_LOCALES })
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}

export class BookingTokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token: string;
}
