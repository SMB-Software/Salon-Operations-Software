import { Module } from '@nestjs/common';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { PlatformController } from './platform.controller.js';
import { PlatformTenantsService } from './platform-tenants.service.js';

/** Platform administration (staff of the SaaS operator, not of a business). */
@Module({
  imports: [AccessControlModule],
  controllers: [PlatformController],
  providers: [PlatformTenantsService],
})
export class PlatformModule {}
