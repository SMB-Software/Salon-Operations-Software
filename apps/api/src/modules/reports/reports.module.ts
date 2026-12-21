import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/**
 * Reports (Phase 3 daily sales; Phase 7 sales, P&L, staff costs, stock, expenses,
 * client benefits, exports). A read model: it queries other modules' tables
 * read-only under RLS and owns none (ADR-020). The dashboard builds on it.
 */
@Module({
  imports: [BranchesModule, TenantsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
