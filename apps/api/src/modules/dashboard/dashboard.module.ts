import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

/** Dashboard (Phase 7): today's and this month's figures, a read model over the reports. */
@Module({
  imports: [BranchesModule, TenantsModule, ReportsModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
