import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { ServicesModule } from '../services/services.module.js';
import { UsersModule } from '../users/users.module.js';
import { AttendanceService } from './attendance.service.js';
import { EmployeesController, RostersController } from './employees.controller.js';
import { EmployeesService } from './employees.service.js';
import { ScheduleService } from './schedule.service.js';

/**
 * Staff (employees, employee_services, employee_shifts, employee_leaves,
 * employee_attendance). Depends on branches, services (skills), users (login
 * links) and audit. Exports the working-time lookup used by booking.
 */
@Module({
  imports: [BranchesModule, ServicesModule, UsersModule],
  controllers: [EmployeesController, RostersController],
  providers: [EmployeesService, ScheduleService, AttendanceService],
  exports: [EmployeesService],
})
export class EmployeesModule {}
