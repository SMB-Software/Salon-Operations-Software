import { Module } from '@nestjs/common';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { BranchesModule } from '../branches/branches.module.js';
import { UsersModule } from '../users/users.module.js';
import { OnboardingService } from './onboarding.service.js';
import { BusinessSettingsController, TenantsController } from './tenants.controller.js';
import { TenantsService } from './tenants.service.js';

/** Businesses: onboarding, profile and business-wide settings. */
@Module({
  imports: [AccessControlModule, BranchesModule, UsersModule],
  controllers: [TenantsController, BusinessSettingsController],
  providers: [OnboardingService, TenantsService],
})
export class TenantsModule {}
