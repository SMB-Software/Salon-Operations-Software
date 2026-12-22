# 10 — Backend Architecture

`apps/api` is one NestJS 12 application: a **modular monolith** (ADR-001). It's one deployable unit with strict internal module boundaries, so a module could be extracted later without rewriting callers.

## Directory structure

```
apps/api/
├── prisma/
│   ├── schema.prisma            # data model (only models of built phases)
│   ├── migrations/              # generated SQL + hand-written RLS/CHECK/GRANT sections
│   └── seed.ts                  # idempotent reference data (permission catalog)
├── prisma.config.ts             # Prisma CLI config (migration URL, seed command)
├── src/
│   ├── main.ts                  # logger, NestFactory, listen
│   ├── bootstrap.ts             # HTTP pipeline shared by main.ts and e2e tests
│   ├── app.module.ts            # root module: infrastructure + feature modules + global providers
│   ├── config/                  # env schema (Zod), AppConfigService, AppConfigModule
│   ├── database/                # PrismaService (RLS-scoped transactions), DatabaseModule
│   ├── common/                  # cross-cutting, framework-level code only
│   │   ├── context/             # RequestContext (AsyncLocalStorage: request id, principal)
│   │   ├── middleware/          # request id + access log
│   │   ├── filters/             # AllExceptionsFilter → error envelope
│   │   ├── interceptors/        # ResponseEnvelopeInterceptor → { data, meta }
│   │   ├── validation/          # global ValidationPipe, field-level error details
│   │   ├── dto/                 # PaginationQueryDto, PaginatedResult
│   │   └── http/                # Swagger setup
│   ├── generated/prisma/        # Prisma client (generated, git-ignored)
│   └── modules/
│       ├── auth/                # Phase 0: @Public, @RequirePermissions; Phase 1: flows and guards
│       └── health/              # liveness + readiness
└── test/                        # e2e: HTTP foundation, tenant isolation
```

## Planned modules and boundaries

| Module                               | Phase | Owns tables                                                                                                                                                                                                                                     | May depend on                                                                                                                                                                            |
| ------------------------------------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`                               | 1     | auth_sessions, verification_tokens                                                                                                                                                                                                              | users, tenants, access-control, audit                                                                                                                                                    |
| `tenants`                            | 1     | tenants, business_settings                                                                                                                                                                                                                      | access-control (seed roles), branches, audit                                                                                                                                             |
| `branches`                           | 1, 2  | branches, branch_settings, branch_business_hours, branch_closures                                                                                                                                                                               | audit                                                                                                                                                                                    |
| `users`                              | 1     | users, tenant_memberships, membership_branches                                                                                                                                                                                                  | access-control, audit, notifications (invite mail)                                                                                                                                       |
| `access-control`                     | 1     | roles, permissions, role_permissions, user_roles                                                                                                                                                                                                | audit                                                                                                                                                                                    |
| `audit`                              | 1     | audit_logs                                                                                                                                                                                                                                      | none (leaf)                                                                                                                                                                              |
| `platform`                           | 1     | none (uses tenants/users services)                                                                                                                                                                                                              | tenants, users                                                                                                                                                                           |
| `customers`                          | 2     | customers, customer_notes                                                                                                                                                                                                                       | audit (merge participants register with it)                                                                                                                                              |
| `employees`                          | 2     | employees, employee_services, employee_shifts, employee_leaves, employee_attendance                                                                                                                                                             | branches, services, users, audit (removal guards register with it)                                                                                                                       |
| `services`                           | 2     | service_categories, services, service_branch_prices, service_addons, service_resources, resources                                                                                                                                               | branches, audit                                                                                                                                                                          |
| `appointments`                       | 2     | appointments, appointment_services, appointment_status_history                                                                                                                                                                                  | branches, customers, employees, services, audit                                                                                                                                          |
| `sales` (POS, invoices, payments)    | 3     | document_sequences, tax_rates, payment_methods, idempotency_keys, invoices (+ items, taxes, tips), payments, credit_notes (+ items), gift_vouchers (+ ledger), cash_drawer_sessions (+ movements)                                               | branches, tenants, customers, employees, services, appointments, audit; Phase 5 modules and inventory through checkout ports                                                             |
| `commissions`, `payroll`             | 4     | commission_rules (+ tiers), commissions (ledger); salary_structures (+ items), payroll_contribution_rules, employee_advances, payroll_periods, payrolls, payroll_items                                                                          | employees, services, branches, tenants, audit; sales (settlement participant)                                                                                                            |
| `packages`, `memberships`, `loyalty` | 5     | service_packages, package_services, customer_packages (+ items), package_usages (ledger); membership_plans, customer_memberships; loyalty_programs, loyalty_transactions (ledger)                                                               | customers, services, sales (checkout ports, settlement participants), audit                                                                                                              |
| `inventory`, `suppliers`             | 6     | product_categories, products, product_batches, inventory_settings, service_recipe_items, stock_balances, stock_movements (ledger), stock_adjustments, stock_transfers (+ items), purchase_orders (+ items), goods_receipts (+ items); suppliers | branches, services (recipes), sales (checkout port, settlement participant, document numbers, idempotency), suppliers (inventory → suppliers), audit                                     |
| `storage`                            | 7     | none (files in local disk, memory or Supabase Storage behind the `FileStorage` port; `GET /files/:token` for signed links)                                                                                                                      | none (global)                                                                                                                                                                            |
| `expenses`                           | 7     | expense_categories, expenses, expense_attachments                                                                                                                                                                                               | branches, storage, audit                                                                                                                                                                 |
| `reports`, `dashboard`               | 3, 7  | read models only, over the Phase 3–7 ledgers ([ADR-020](20-architecture-decisions.md#adr-020-reports-read-the-ledgers-live)); `dashboard` composes the report queries                                                                           | branches, tenants, audit (exports)                                                                                                                                                       |
| `data-export`                        | 7     | none (reads every tenant table, found from the catalogue, into a ZIP)                                                                                                                                                                           | storage, audit                                                                                                                                                                           |
| `jobs`                               | 8     | outbox_events (transactional outbox); the `JobQueue` port (BullMQ / local / manual) and schedules ([ADR-022](20-architecture-decisions.md#adr-022-job-queue-port-transactional-outbox-and-cross-tenant-job-reads))                              | none (global; modules publish and subscribe)                                                                                                                                             |
| `notifications`                      | 8     | notification_settings, notification_templates, notifications, message_deliveries, staff_notifications, staff_notification_reads                                                                                                                 | customers (profiles, consent, merge participant), jobs (outbox subscribers, sweeps), audit; reads appointments, branches, packages, memberships and stock through `MessageContextReader` |
| `marketing`                          | 8     | customer_segments, campaigns                                                                                                                                                                                                                    | notifications (planning and sending campaign messages), branches, jobs, audit                                                                                                            |

The brief's list is grouped slightly differently here. `roles` and `permissions` become one `access-control` module because they change together. `pos`, `invoices` and `payments` become one `sales` module because one checkout transaction spans all three, and splitting them would force distributed transactions inside a monolith.

### Boundary rules

1. A module's tables are written **only** by that module's services. Other modules call its exported service, or read through a query service it exports. They never inject Prisma to touch another module's tables.
2. A module exports a small public surface (`exports: [CustomersService]`). Everything else is internal.
3. Dependencies point one way (see the table). Cycles are design errors: fix them with domain events, not `forwardRef`.
4. Side effects that shouldn't block the transaction go through domain events (`@nestjs/event-emitter` in-process, after commit). Side effects that must survive a crash (client messages) go through the **transactional outbox**: `OutboxService.publish(tx, …)` in the same transaction, relayed by the worker to one queued job per subscriber ([ADR-022](20-architecture-decisions.md#adr-022-job-queue-port-transactional-outbox-and-cross-tenant-job-reads)). Since Phase 8 appointments publish `appointment.booked|rescheduled|cancelled` there.
5. `common/` holds framework plumbing only, never business logic.
6. When a lower module must ask a higher one ("can this customer be merged?", "can this employee be removed?"), the lower module defines a small interface and the higher one registers an implementation at start-up (`CustomersService.registerMergeParticipant`, implemented by `appointments` and `sales`; `EmployeesService.registerRemovalGuard`, implemented by `appointments`; `InvoicesService.registerSettlementParticipant`, implemented by `commissions`, which earns and reverses commissions inside the sale's own transaction, see [ADR-016](20-architecture-decisions.md#adr-016-commissions-are-written-in-the-sales-transaction); `SalesPorts.registerPackages|registerMemberships|registerLoyalty`, implemented by `packages`, `memberships` and `loyalty`, which price, sell and redeem their lines and payments inside checkout, see [ADR-018](20-architecture-decisions.md#adr-018-checkout-ports-for-packages-memberships-and-loyalty); `SalesPorts.registerInventory`, implemented by `inventory`, which prices product lines and takes the sale's stock, see [ADR-019](20-architecture-decisions.md#adr-019-inventory-at-checkout)). The dependency arrow stays one way.
7. Checkout spans modules in **one transaction**: `sales` calls `AppointmentsService.lockForCheckout` / `completeForCheckout` with its own transaction client, so the invoice and the completed appointment commit together. Domain events (`invoice.issued|paid|voided|refunded`, `appointment.status-changed`) are emitted only after commit, and never for a replayed idempotent request.

## Request pipeline

```
HTTP request
 → helmet, CORS                                 (bootstrap.ts)
 → RequestContextMiddleware                     request id, access log, ALS store
 → ThrottlerGuard                               rate limit (global)
 → [Phase 1] JwtAuthGuard → PermissionsGuard    principal + permissions into RequestContext
 → ValidationPipe                               DTO validation, whitelist, transform
 → Controller (thin: map HTTP ↔ service call)
 → Service (business rules; PrismaService.withCurrentTenant for data)
 → ResponseEnvelopeInterceptor                  { data } / { data, meta }
 → AllExceptionsFilter (on error)               { error: { code, message, details, requestId, … } }
```

## Cross-cutting concerns

| Concern       | Implementation                                                                                                                                                                                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configuration | `envSchema` (Zod) validated at boot. Typed `AppConfigService.get()`. `process.env` is read nowhere else. Secure defaults derive from `NODE_ENV` (Swagger off, JSON logs and the RLS role check enforced in production).                                                                                                                  |
| Logging       | Nest `ConsoleLogger` in JSON mode in production: one JSON object per line, to stdout, collected by the host. Access log per request: `requestId, method, path, statusCode, durationMs, tenantId`. Never log request bodies, tokens, passwords or personal data.                                                                          |
| Correlation   | `x-request-id`: accepted from the caller if it is safe (`[A-Za-z0-9._-]{8,128}`), generated otherwise. Echoed in the response header and in every error body.                                                                                                                                                                            |
| Errors        | `AllExceptionsFilter` maps `HttpException`, validation errors, throttling and known Prisma errors (P2002 → 409, P2003 → 409, P2025 → 404). Anything else is logged with its stack and returned as a generic 500.                                                                                                                         |
| Validation    | Global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted` and `transform`. Errors are flattened to `details: { "address.city": [...] }`.                                                                                                                                                                                          |
| Transactions  | `prisma.withTenant(tenantId, async tx => …)` is the unit of work. Pass `tx` down to every repository or service call that must be atomic. Use `isolationLevel: 'Serializable'` (or row locks) for counters and balances.                                                                                                                 |
| Versioning    | URI versioning, global prefix `api`, default version `1` → `/api/v1/...`. A breaking change gets `@Version('2')` on the affected handlers only.                                                                                                                                                                                          |
| API docs      | `@nestjs/swagger` with the CLI plugin (DTO properties and JSDoc comments become schema). UI at `/api/docs`, JSON at `/api/docs-json`. Disabled in production by default.                                                                                                                                                                 |
| Health        | `GET /api/v1/health` (liveness, no dependencies) and `GET /api/v1/health/ready` (database ping, 3 s timeout, 503 when down). Both `@Public()` and skip throttling.                                                                                                                                                                       |
| Rate limiting | `@nestjs/throttler` global default (`THROTTLE_LIMIT` per `THROTTLE_TTL_MS` per IP). Auth and onboarding endpoints have tighter per-route limits. `THROTTLE_ENABLED=false` turns limiting off for automated tests; the config schema refuses it in production. Set `TRUST_PROXY=true` behind a load balancer so the client IP is correct. |
| Shutdown      | `enableShutdownHooks()`; Prisma disconnects in `onModuleDestroy`.                                                                                                                                                                                                                                                                        |

## Background jobs (Phase 8)

- The **worker** is the same codebase without HTTP (`src/worker.ts`, `pnpm --filter @salon/api worker` after a build). It relays the outbox, runs queued jobs (message sends, campaign dispatch) and the schedules. In development the API runs it in-process (`JOBS_IN_API`, default unless the driver is `bullmq`).
- Modules register work at start-up: `OutboxService.subscribe(type, name, handler)`, `JobsService.registerSweep({ name, everyMs, run(tenantId, now) })` (once per active business), `JobsService.registerTask({ name, everyMs, run(now) })` (once for the platform), `JobQueue.handle(name, handler)`.
- Jobs have no request principal: they take `tenantId` explicitly and work inside `PrismaService.withTenant()`. Reads across businesses live in `*.cross-tenant.ts` files (system connection, column-level grants); ESLint allows the system connection there only.
- Every job must be safe to run twice: plan with a dedupe key, claim with a conditional update, and treat "already done" as success.

## Database access

- **Prisma 7 client** generated into `src/generated/prisma` (ESM, `.js` import extensions) and constructed with the **node-postgres driver adapter** (`@prisma/adapter-pg`).
- `PrismaService` connects with `DATABASE_URL` as `salon_app`. The pool connects lazily, so the API starts and reports "not ready" when the database is down. With `DATABASE_ROLE_CHECK=enforce` it refuses to start if the role can bypass RLS.
- The Prisma CLI (migrate, seed, studio) uses `MIGRATION_DATABASE_URL` (owner role, direct connection). The app never sees that URL.
- Supabase: `DATABASE_URL` → Supavisor **transaction** pooler (port 6543) as `salon_app.<project-ref>`. `MIGRATION_DATABASE_URL` → direct connection or **session** pooler (port 5432) as `postgres`. Transaction-local `set_config` makes RLS context compatible with transaction pooling.

## Testing hooks

`configureApp()` is shared by `main.ts` and the e2e tests, so tests exercise the real pipeline. See [16-testing-strategy.md](16-testing-strategy.md).
