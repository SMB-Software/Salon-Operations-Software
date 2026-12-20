import { Module } from '@nestjs/common';
import { CommissionsModule } from '../commissions/commissions.module.js';
import { EmployeesModule } from '../employees/employees.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { PayrollRunsController, PayrollSetupController } from './payroll.controller.js';
import { PayrollRunsService } from './payroll-runs.service.js';
import { PayrollSetupService } from './payroll-setup.service.js';

/**
 * Payroll (Phase 4): salary_structures, salary_structure_items,
 * payroll_contribution_rules, employee_advances, payroll_periods, payrolls,
 * payroll_items. Depends on commissions (unpaid commission and tips, marked
 * paid out on lock), employees and tenants.
 */
@Module({
  imports: [CommissionsModule, EmployeesModule, TenantsModule],
  controllers: [PayrollSetupController, PayrollRunsController],
  providers: [PayrollSetupService, PayrollRunsService],
})
export class PayrollModule {}
