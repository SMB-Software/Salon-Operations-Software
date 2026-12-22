import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  type Customer,
  type CustomerNote,
  GENDERS,
  type Gender,
  type ChannelConsent,
  type MarketingConsent,
  SUPPORTED_LOCALES,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { lowerTrim, trim, trimToNull } from '../../../common/validation/transforms.js';
import { IsLocalDate } from '../../../common/validation/operations.validators.js';

export class ConsentDto {
  @IsBoolean()
  sms: boolean;

  @IsBoolean()
  whatsapp: boolean;

  @IsBoolean()
  email: boolean;
}

export class CreateCustomerDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName: string;

  /**
   * Any common format: "077 123 4567", "0771234567" or "+94771234567".
   * National numbers are read in the business's country and stored as E.164.
   */
  @ApiPropertyOptional({ example: '077 123 4567' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(lowerTrim)
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({ enum: GENDERS })
  @IsOptional()
  @IsIn(GENDERS)
  gender?: Gender | null;

  @ApiPropertyOptional({ example: '1994-08-21' })
  @IsOptional()
  @IsLocalDate()
  dateOfBirth?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(200)
  addressLine1?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  city?: string | null;

  /** Allergies and sensitivities, shown as an alert on bookings. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  allergies?: string | null;

  @ApiPropertyOptional({ enum: SUPPORTED_LOCALES })
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  preferredLocale?: string | null;

  /** Marketing consent per channel. Omitted on create = no consent. */
  @ApiPropertyOptional({ type: ConsentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ConsentDto)
  consent?: ConsentDto;

  /**
   * Consent to appointment messages (confirmations, reminders, expiry
   * notices) per channel. Omitted on create = none: no message is sent.
   */
  @ApiPropertyOptional({ type: ConsentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ConsentDto)
  reminders?: ConsentDto;
}

export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}

const SORTABLE = ['fullName', 'createdAt'] as const;

export class ListCustomersQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SORTABLE, default: 'fullName' })
  @IsOptional()
  @IsIn(SORTABLE)
  sort: (typeof SORTABLE)[number] = 'fullName';

  /** Only clients added at or after this instant (e.g. the start of the month, for "new clients"). */
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  createdFrom?: string;
}

export class MergeCustomerDto {
  /** The duplicate profile. It is folded into the profile in the URL and then hidden. */
  @IsUUID()
  sourceId: string;
}

export class CreateNoteDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  pinned?: boolean;
}

export class UpdateNoteDto extends PartialType(CreateNoteDto) {}

export class CustomerResponseDto implements Customer {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  gender: Gender | null;
  dateOfBirth: string | null;
  addressLine1: string | null;
  city: string | null;
  allergies: string | null;
  preferredLocale: string | null;
  consent: MarketingConsent;
  reminders: ChannelConsent;
  createdAt: string;
  updatedAt: string;
}

export class CustomerNoteResponseDto implements CustomerNote {
  id: string;
  body: string;
  pinned: boolean;
  author: { userId: string | null; name: string | null };
  createdAt: string;
  updatedAt: string;
}
