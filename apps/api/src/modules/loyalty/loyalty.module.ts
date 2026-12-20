import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { LoyaltyController } from './loyalty.controller.js';
import { LoyaltyService } from './loyalty.service.js';

/**
 * Loyalty (Phase 5): the programme (loyalty_programs) and the points ledger
 * (loyalty_transactions). A checkout port of sales (points as a payment) and
 * a settlement participant (earn on payment, take back on refunds and voids).
 * Depends on sales (and its payment method settings), customers (merges) and
 * tenants.
 */
@Module({
  imports: [SalesModule, CustomersModule, TenantsModule],
  controllers: [LoyaltyController],
  providers: [LoyaltyService],
})
export class LoyaltyModule {}
