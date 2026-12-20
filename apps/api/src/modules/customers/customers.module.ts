import { Module } from '@nestjs/common';
import { CustomerNotesService } from './customer-notes.service.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';

/**
 * Clients (customers, customer_notes). Depends on audit only. Modules that
 * reference clients register a merge participant with CustomersService.
 */
@Module({
  controllers: [CustomersController],
  providers: [CustomersService, CustomerNotesService],
  exports: [CustomersService],
})
export class CustomersModule {}
