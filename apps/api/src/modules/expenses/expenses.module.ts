import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { ExpenseCategoriesService } from './expense-categories.service.js';
import { ExpensesController } from './expenses.controller.js';
import { ExpensesService } from './expenses.service.js';

/**
 * Expenses (Phase 7): categories, expenses and their receipt files (file
 * storage port, ADR-021). Depends on branches; reports read its tables.
 */
@Module({
  imports: [BranchesModule],
  controllers: [ExpensesController],
  providers: [ExpensesService, ExpenseCategoriesService],
  exports: [ExpensesService],
})
export class ExpensesModule {}
