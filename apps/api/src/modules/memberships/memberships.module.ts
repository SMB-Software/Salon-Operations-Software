import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import {
  CustomerMembershipsController,
  MembershipPlansController,
} from './memberships.controller.js';
import { MembershipsService } from './memberships.service.js';

/**
 * Memberships (Phase 5): plans (membership_plans) and what clients hold
 * (customer_memberships). A checkout port of sales (sell, member discount for
 * the pricing engine) and a settlement participant (activate, void, end on a
 * refund). Depends on sales, customers (merges) and tenants.
 */
@Module({
  imports: [SalesModule, CustomersModule, TenantsModule],
  controllers: [MembershipPlansController, CustomerMembershipsController],
  providers: [MembershipsService],
})
export class MembershipsModule {}
