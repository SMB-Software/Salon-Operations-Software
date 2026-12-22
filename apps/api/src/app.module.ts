import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor.js';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware.js';
import { AppConfigModule } from './config/config.module.js';
import { AppConfigService } from './config/app-config.service.js';
import { DatabaseModule } from './database/database.module.js';
import { AccessControlModule } from './modules/access-control/access-control.module.js';
import { AppointmentsModule } from './modules/appointments/appointments.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BranchesModule } from './modules/branches/branches.module.js';
import { CommissionsModule } from './modules/commissions/commissions.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { EmployeesModule } from './modules/employees/employees.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { DataExportModule } from './modules/data-export/data-export.module.js';
import { ExpensesModule } from './modules/expenses/expenses.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { LoyaltyModule } from './modules/loyalty/loyalty.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { MarketingModule } from './modules/marketing/marketing.module.js';
import { MembershipsModule } from './modules/memberships/memberships.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OnlineBookingModule } from './modules/online-booking/online-booking.module.js';
import { PackagesModule } from './modules/packages/packages.module.js';
import { PayrollModule } from './modules/payroll/payroll.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import { StorageModule } from './modules/storage/storage.module.js';
import { ServicesModule } from './modules/services/services.module.js';
import { SuppliersModule } from './modules/suppliers/suppliers.module.js';
import { TenantsModule } from './modules/tenants/tenants.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { WaitlistModule } from './modules/waitlist/waitlist.module.js';

@Module({
  imports: [
    // Infrastructure
    AppConfigModule,
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        throttlers: [{ ttl: config.get('THROTTLE_TTL_MS'), limit: config.get('THROTTLE_LIMIT') }],
        skipIf: () => !config.get('THROTTLE_ENABLED'),
      }),
    }),

    // In-process domain events, emitted after commit (docs/10 boundary rule 4).
    EventEmitterModule.forRoot({ wildcard: false, ignoreErrors: false }),

    // Cross-cutting (global providers)
    AuditModule,
    MailModule,
    StorageModule,
    // Job queue, transactional outbox, scheduled sweeps (Phase 8, ADR-022)
    JobsModule,

    // Feature modules (docs/10-backend-architecture.md lists the planned modules)
    AuthModule,
    AccessControlModule,
    TenantsModule,
    BranchesModule,
    UsersModule,
    PlatformModule,
    // Phase 2: core salon operations
    CustomersModule,
    ServicesModule,
    EmployeesModule,
    AppointmentsModule,
    // Phase 3: sales and revenue
    SalesModule,
    ReportsModule,
    // Phase 4: employee compensation
    CommissionsModule,
    PayrollModule,
    // Phase 5: packages, memberships, loyalty
    PackagesModule,
    MembershipsModule,
    LoyaltyModule,
    // Phase 6: inventory and suppliers
    SuppliersModule,
    InventoryModule,
    // Phase 7: finance and analytics
    ExpensesModule,
    DashboardModule,
    DataExportModule,
    // Phase 8: automation and integrations
    NotificationsModule,
    MarketingModule,
    HealthModule,
    // Phase 9: online booking, deposits, waitlist
    OnlineBookingModule,
    WaitlistModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('{*path}');
  }
}
