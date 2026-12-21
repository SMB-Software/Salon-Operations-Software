import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BranchesModule } from '../branches/branches.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { EmployeesModule } from '../employees/employees.module.js';
import { ServicesModule } from '../services/services.module.js';
import { TenantsModule } from '../tenants/tenants.module.js';
import { CashDrawerService } from './cash-drawer.service.js';
import { DocumentSequencesService } from './document-sequences.service.js';
import { GiftVouchersService } from './gift-vouchers.service.js';
import { IdempotencyService } from './idempotency.service.js';
import { InvoiceCorrectionsService } from './invoice-corrections.service.js';
import { InvoicesService } from './invoices.service.js';
import { PaymentsService } from './payments.service.js';
import {
  CashDrawerController,
  GiftVouchersController,
  InvoicesController,
  SalesSetupController,
} from './sales.controller.js';
import { SalesPorts } from './sales.ports.js';
import { SalesSettingsService } from './sales-settings.service.js';

/**
 * Sales (Phase 3): checkout, invoices and credit notes, payments, taxes and
 * service charge, tips, gift vouchers and the cash drawer. Depends on
 * branches, tenants (business settings), customers, employees, services and
 * appointments (checkout completes the visit). Emits invoice.* domain events
 * after commit. Packages, memberships and loyalty (Phase 5) plug into checkout
 * through SalesPorts and the settlement participants, and so does inventory
 * (Phase 6) for retail products and the stock services use.
 */
@Module({
  imports: [
    BranchesModule,
    TenantsModule,
    CustomersModule,
    EmployeesModule,
    ServicesModule,
    AppointmentsModule,
  ],
  controllers: [
    InvoicesController,
    SalesSetupController,
    GiftVouchersController,
    CashDrawerController,
  ],
  providers: [
    SalesPorts,
    IdempotencyService,
    DocumentSequencesService,
    SalesSettingsService,
    CashDrawerService,
    GiftVouchersService,
    PaymentsService,
    InvoicesService,
    InvoiceCorrectionsService,
  ],
  // Inventory (Phase 6) numbers its stock documents and makes them retry-safe
  // with the same sequences and idempotency keys as sales documents.
  exports: [
    InvoicesService,
    SalesPorts,
    SalesSettingsService,
    DocumentSequencesService,
    IdempotencyService,
  ],
})
export class SalesModule {}
