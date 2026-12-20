import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { EmployeesModule } from '../employees/employees.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { ServicesModule } from '../services/services.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { CommissionRulesService } from './commission-rules.service.js';
import { CommissionRulesController, CommissionsController } from './commissions.controller.js';
import { CommissionsService } from './commissions.service.js';

/**
 * Commissions (Phase 4): rules (commission_rules, commission_rule_tiers) and
 * the ledger (commissions). Depends on sales (a settlement participant of
 * invoices: earns on payment, reverses on refund and void, in the same
 * transaction), services (categories), employees, branches and tenants.
 * Exports the ledger to payroll.
 */
@Module({
  imports: [SalesModule, ServicesModule, EmployeesModule, BranchesModule, TenantsModule],
  controllers: [CommissionRulesController, CommissionsController],
  providers: [CommissionRulesService, CommissionsService],
  exports: [CommissionsService],
})
export class CommissionsModule {}
