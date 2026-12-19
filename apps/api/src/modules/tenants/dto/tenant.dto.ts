import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  type BusinessSettings,
  type OnboardingDefaults,
  SUPPORTED_LOCALES,
  type TenantProfile,
  type TenantStatus,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsISO31661Alpha2,
  IsISO4217CurrencyCode,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateNested,
} from 'class-validator';
import {
  E164_MESSAGE,
  E164_PATTERN,
  lowerTrim,
  trim,
  trimToNull,
  upperTrim,
} from '../../../common/validation/transforms.js';
import { CreateBranchDto, PercentageConstraint } from '../../branches/dto/branch.dto.js';

export const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export class TenantProfileFields {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(200)
  legalName?: string | null;

  /** ISO 3166-1 alpha-2, e.g. "LK". */
  @Transform(upperTrim)
  @IsISO31661Alpha2()
  countryCode: string;

  /** ISO 4217, e.g. "LKR". */
  @Transform(upperTrim)
  @IsISO4217CurrencyCode()
  currencyCode: string;

  /** IANA timezone, e.g. "Asia/Colombo". */
  @Transform(trim)
  @IsTimeZone()
  timezone: string;

  @IsIn(SUPPORTED_LOCALES)
  defaultLocale: string;
}

export class OnboardBusinessDto extends TenantProfileFields {
  /** URL handle; generated from the name when omitted. */
  @ApiPropertyOptional({ example: 'lotus-salon' })
  @IsOptional()
  @Transform(lowerTrim)
  @Matches(SLUG_PATTERN, {
    message: 'slug must be lowercase letters, digits and dashes (max 63)',
  })
  slug?: string;
}

/** POST /tenants: a new business with its first branch. */
export class OnboardTenantDto {
  @ValidateNested()
  @Type(() => OnboardBusinessDto)
  business: OnboardBusinessDto;

  @ValidateNested()
  @Type(() => CreateBranchDto)
  branch: CreateBranchDto;
}

/** PATCH /tenants/current. The slug is fixed (it may appear in links). */
export class UpdateTenantProfileDto extends PartialType(TenantProfileFields) {}

export class UpdateBusinessSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(lowerTrim)
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({ example: '+94112345678' })
  @IsOptional()
  @Transform(trimToNull)
  @Matches(E164_PATTERN, { message: E164_MESSAGE })
  phone?: string | null;

  @ApiPropertyOptional({ example: 'https://lotus.lk' })
  @IsOptional()
  @Transform(trimToNull)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(200)
  website?: string | null;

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
  @MaxLength(200)
  addressLine2?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  city?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  region?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(20)
  postalCode?: string | null;

  @ApiPropertyOptional({ example: 'PV 12345' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(50)
  registrationNumber?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(50)
  taxRegistrationNumber?: string | null;

  @ApiPropertyOptional({ example: 'INV' })
  @IsOptional()
  @Transform(upperTrim)
  @Matches(/^[A-Z0-9-]{1,10}$/, {
    message: 'invoicePrefix must be 1–10 uppercase letters, digits or dashes',
  })
  invoicePrefix?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  invoiceFooter?: string | null;

  /** Percentage as a string ("10", "12.5"); null = no service charge. */
  @ApiPropertyOptional({ example: '10' })
  @IsOptional()
  @Validate(PercentageConstraint)
  serviceChargeRate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  pricesIncludeTax?: boolean;

  @ApiPropertyOptional({ example: '#7C3A5B' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || null : value,
  )
  @Matches(/^#[0-9A-F]{6}$/, { message: 'brandColor must be a hex colour like #7C3A5B' })
  brandColor?: string | null;

  @ApiPropertyOptional({ enum: ['H12', 'H24'], nullable: true })
  @IsOptional()
  @IsIn(['H12', 'H24'])
  timeFormat?: 'H12' | 'H24' | null;

  /** ISO weekday: 1 = Monday … 7 = Sunday. */
  @ApiPropertyOptional({ minimum: 1, maximum: 7 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(7)
  weekStartsOn?: number;
}

export class TenantProfileResponseDto implements TenantProfile {
  id: string;
  name: string;
  slug: string;
  legalName: string | null;
  status: TenantStatus;
  countryCode: string;
  currencyCode: string;
  timezone: string;
  defaultLocale: string;
  createdAt: string;
  updatedAt: string;
}

export class BusinessSettingsResponseDto implements BusinessSettings {
  email: string | null;
  phone: string | null;
  website: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  registrationNumber: string | null;
  taxRegistrationNumber: string | null;
  invoicePrefix: string;
  invoiceFooter: string | null;
  serviceChargeRate: string | null;
  pricesIncludeTax: boolean;
  brandColor: string | null;
  timeFormat: 'H12' | 'H24' | null;
  weekStartsOn: number;
  updatedAt: string;
}

export class OnboardingDefaultsDto implements OnboardingDefaults {
  countryCode: string;
  currencyCode: string;
  timezone: string;
  defaultLocale: string;
  supportedLocales: string[];
}
