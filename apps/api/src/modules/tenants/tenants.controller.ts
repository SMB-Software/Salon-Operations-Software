import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Authenticated } from '../auth/decorators/authenticated.decorator.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import {
  BusinessSettingsResponseDto,
  OnboardingDefaultsDto,
  OnboardTenantDto,
  TenantProfileResponseDto,
  UpdateBusinessSettingsDto,
  UpdateTenantProfileDto,
} from './dto/tenant.dto.js';
import { OnboardingService } from './onboarding.service.js';
import { TenantsService } from './tenants.service.js';

@ApiTags('Businesses')
@ApiBearerAuth('access-token')
@Controller('tenants')
export class TenantsController {
  constructor(
    private readonly onboarding: OnboardingService,
    private readonly tenants: TenantsService,
  ) {}

  @Get('onboarding-defaults')
  @Authenticated()
  @ApiOperation({
    summary: 'Suggested country, currency, timezone and language for a new business',
  })
  defaults(): OnboardingDefaultsDto {
    return this.onboarding.defaults();
  }

  @Post()
  @Authenticated()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Create a business with its first branch; you become its owner',
    description: 'Then call POST /auth/switch-tenant to work in it.',
  })
  @ApiForbiddenResponse({ description: 'EMAIL_NOT_VERIFIED' })
  @ApiConflictResponse({ description: 'SLUG_TAKEN, BRANCH_CODE_TAKEN' })
  @ApiUnprocessableEntityResponse({ description: 'TENANT_LIMIT' })
  create(@Body() dto: OnboardTenantDto): Promise<TenantProfileResponseDto> {
    return this.onboarding.onboard(dto);
  }

  @Get('current')
  @RequirePermissions('settings.view')
  @ApiOperation({ summary: 'Profile of the active business' })
  current(): Promise<TenantProfileResponseDto> {
    return this.tenants.getProfile();
  }

  @Patch('current')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Change the business profile (the slug cannot change)' })
  updateCurrent(@Body() dto: UpdateTenantProfileDto): Promise<TenantProfileResponseDto> {
    return this.tenants.updateProfile(dto);
  }
}

@ApiTags('Businesses')
@ApiBearerAuth('access-token')
@Controller('settings')
export class BusinessSettingsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  @RequirePermissions('settings.view')
  @ApiOperation({ summary: 'Business-wide settings (contact, invoicing, display)' })
  get(): Promise<BusinessSettingsResponseDto> {
    return this.tenants.getSettings();
  }

  @Patch()
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Change business-wide settings' })
  update(@Body() dto: UpdateBusinessSettingsDto): Promise<BusinessSettingsResponseDto> {
    return this.tenants.updateSettings(dto);
  }
}
