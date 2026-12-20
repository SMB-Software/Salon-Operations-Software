import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { ResourcesService } from './resources.service.js';
import { ServiceCategoriesService } from './service-categories.service.js';
import {
  ResourcesController,
  ServiceCategoriesController,
  ServicesController,
} from './services.controller.js';
import { ServicesService } from './services.service.js';

/**
 * Service catalogue and resources (service_categories, services,
 * service_branch_prices, service_addons, service_resources, resources).
 * Depends on branches and audit.
 */
@Module({
  imports: [BranchesModule],
  controllers: [ServicesController, ServiceCategoriesController, ResourcesController],
  providers: [ServicesService, ServiceCategoriesService, ResourcesService],
  exports: [ServicesService, ResourcesService],
})
export class ServicesModule {}
