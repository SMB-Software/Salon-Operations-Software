import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { EmployeesModule } from '../employees/employees.module.js';
import { ServicesModule } from '../services/services.module.js';
import { AppointmentsController, CustomerVisitsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';
import { AvailabilityService } from './availability.service.js';

/**
 * Appointments (appointments, appointment_services, appointment_status_history)
 * and the availability engine. Depends on branches (opening hours), customers,
 * employees (rosters), services (catalogue, resources) and audit. Emits
 * appointment.* domain events after commit.
 */
@Module({
  imports: [BranchesModule, CustomersModule, EmployeesModule, ServicesModule],
  controllers: [AppointmentsController, CustomerVisitsController],
  providers: [AppointmentsService, AvailabilityService],
  exports: [AppointmentsService, AvailabilityService],
})
export class AppointmentsModule {}
