import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/**
 * Reports (Phase 3: daily sales). A read model: it queries the sales tables
 * directly (read-only, under RLS) and owns no tables. Phase 7 adds more.
 */
@Module({
  imports: [BranchesModule, TenantsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
