import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { ServicesModule } from '../services/services.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { CustomerPackagesService } from './customer-packages.service.js';
import { CustomerPackagesController, PackagesController } from './packages.controller.js';
import { PackagesService } from './packages.service.js';

/**
 * Packages (Phase 5): the catalogue (service_packages, package_services) and
 * what clients hold (customer_packages, customer_package_items and the
 * package_usages ledger). Plugs into sales as a checkout port (sell, redeem)
 * and a settlement participant (activate on payment, give back or void on a
 * void, end on a refund). Depends on sales, customers (merges), services and
 * tenants.
 */
@Module({
  imports: [SalesModule, CustomersModule, ServicesModule, TenantsModule],
  controllers: [PackagesController, CustomerPackagesController],
  providers: [PackagesService, CustomerPackagesService],
})
export class PackagesModule {}
