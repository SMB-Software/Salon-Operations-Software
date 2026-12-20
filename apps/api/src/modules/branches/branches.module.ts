import { Module } from '@nestjs/common';
import { BranchScheduleService } from './branch-schedule.service.js';
import { BranchesController } from './branches.controller.js';
import { BranchesService } from './branches.service.js';

/**
 * Branches, setting overrides, opening hours and closures (branches,
 * branch_settings, branch_business_hours, branch_closures). Depends on audit.
 */
@Module({
  controllers: [BranchesController],
  providers: [BranchesService, BranchScheduleService],
  exports: [BranchesService, BranchScheduleService],
})
export class BranchesModule {}
