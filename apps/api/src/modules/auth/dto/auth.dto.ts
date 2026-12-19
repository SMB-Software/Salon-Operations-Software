import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  type AcceptInvitePreview,
  type AcceptInviteResponse,
  type AcceptedResponse,
  type ActiveTenant,
  type AuthTokenResponse,
  type BranchAccess,
  type BranchOption,
  type MeResponse,
  PASSWORD_MAX_LENGTH,
  SUPPORTED_LOCALES,
  type SessionUser,
  type TenantOption,
} from '@salon/shared';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  E164_MESSAGE,
  E164_PATTERN,
  lowerTrim,
  trim,
  trimToNull,
} from '../../../common/validation/transforms.js';

/** Emailed tokens are 43 URL-safe characters; the length cap keeps junk out cheaply. */
class TokenDto {
  @IsString()
  @MaxLength(128)
  token: string;
}

export class EmailDto {
  @Transform(lowerTrim)
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class SignInDto extends EmailDto {
  /** Not checked against the password policy: old passwords must still sign in. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

export class CompleteSignUpDto extends TokenDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName: string;

  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

export class ResetPasswordDto extends TokenDto {
  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

export class VerifyEmailDto extends TokenDto {}
export class InviteTokenDto extends TokenDto {}

export class AcceptInviteDto extends TokenDto {
  /** Required when the person has no account yet (see the preview). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName?: string;
}

export class SwitchTenantDto {
  @IsUUID()
  tenantId: string;
}

export class SignOutDto {
  /** Also end every other session of this account. */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  everywhere?: boolean;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  currentPassword: string;

  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  newPassword: string;
}

export class UpdateProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName?: string;

  @ApiPropertyOptional({ example: '+94771234567' })
  @IsOptional()
  @Transform(trimToNull)
  @Matches(E164_PATTERN, { message: E164_MESSAGE })
  phone?: string | null;

  /** UI language; null follows the business default. */
  @ApiPropertyOptional({ enum: SUPPORTED_LOCALES })
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  preferredLocale?: string | null;
}

// --- Responses (implement the shared contracts) --------------------------------

export class SessionUserDto implements SessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  preferredLocale: string | null;
  emailVerified: boolean;
  platformRole: 'SUPER_ADMIN' | 'PLATFORM_ADMIN' | null;
}

export class TenantOptionDto implements TenantOption {
  id: string;
  name: string;
  slug: string;
  roles: string[];
}

export class ActiveTenantDto implements ActiveTenant {
  id: string;
  name: string;
  slug: string;
  countryCode: string;
  currencyCode: string;
  timezone: string;
  defaultLocale: string;
}

export class BranchOptionDto implements BranchOption {
  id: string;
  name: string;
  code: string;
  timezone: string | null;
}

export class MeResponseDto implements MeResponse {
  user: SessionUserDto;
  tenants: TenantOptionDto[];
  activeTenant: ActiveTenantDto | null;
  permissions: string[];
  /** 'ALL' or a list of branch ids. */
  branchAccess: BranchAccess;
  branches: BranchOptionDto[];
}

export class AuthTokenResponseDto implements AuthTokenResponse {
  accessToken: string;
  expiresIn: number;
  me: MeResponseDto;
}

export class AcceptInvitePreviewDto implements AcceptInvitePreview {
  email: string;
  fullName: string;
  tenantName: string;
  requiresPassword: boolean;
}

export class AcceptInviteResponseDto implements AcceptInviteResponse {
  tenantName: string;
  auth: AuthTokenResponseDto | null;
}

export class AcceptedResponseDto implements AcceptedResponse {
  message: string;
}
