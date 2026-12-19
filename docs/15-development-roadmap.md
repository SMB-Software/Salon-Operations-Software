# 15 — Development Roadmap

Each phase ships working, tested modules end to end: schema, API, UI and tests. A phase is **done** only when its acceptance criteria pass in CI and the docs match the code. Entities are listed in [06-database-design.md](06-database-design.md#planned-entities-by-phase); permissions in [08](08-authentication-authorization.md).

Cross-cutting definition of done for every module:

- RLS policy, narrow GRANT, and the table added to the isolation e2e test.
- `@RequirePermissions` on every endpoint; permission keys added to the catalog and the role matrix.
- Swagger documented; unit tests for services; e2e tests for the happy path and the main authorization failures.
- Audit log entries for sensitive actions.
- UI: loading, empty and error states; works at 360 px; strings in the i18n catalogue.

---

## Phase 0: Architecture & foundation ✅

**Objectives**: decisions, documentation, monorepo, foundations for both apps, the platform-core schema with RLS.

**Phase 0 status**

| Area     | Done                                                                                                                                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docs     | 20 documents + README, CONTRIBUTING, ADR log                                                                                                                                                         |
| Monorepo | pnpm workspaces, shared TS/ESLint/Prettier config, `@salon/shared` contracts, CI workflow                                                                                                            |
| API      | Config validation, Prisma 7 + RLS-scoped `withTenant`, request context, envelope, error filter, validation, versioning, Swagger, health/readiness, throttling, helmet, JSON logging, auth decorators |
| Database | Platform-core schema (9 tables), initial migration with RLS, CHECKs, grants; permission seed; Docker Postgres                                                                                        |
| Web      | Design tokens, shadcn primitives, app shell (sidebar, header, mobile nav), login UI, dashboard placeholder, error/loading/404 states                                                                 |
| Tests    | Unit tests (shared, API, web), API e2e (HTTP pipeline, tenant isolation), Playwright smoke specs                                                                                                     |

**Deferred to Phase 1** (deliberately): auth flows and guards, system DB client, audit log, business settings, i18n, session handling in the web app.

---

## Phase 1: Core platform ✅

**Objectives**: real sign-in; tenant onboarding; branches, users, roles and settings management; audit trail.

|            |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modules    | `auth`, `tenants`, `branches`, `users`, `access-control`, `audit`, `platform`                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Depends on | Phase 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| DB changes | `auth_sessions`, `verification_tokens`, `audit_logs`, `business_settings`, `branch_settings`; `salon_system` role + `SystemPrismaService`; triggers to block UPDATE/DELETE on `audit_logs`                                                                                                                                                                                                                                                                                                                                    |
| Backend    | Sign-in / refresh rotation / sign-out / switch-tenant / `me`; invite, accept, verify email, forgot/reset password; global `JwtAuthGuard` and `PermissionsGuard` with branch access; onboarding (create tenant + first branch + system roles + owner membership in one transaction); CRUD for branches, members (invite, suspend, roles, branch access), custom roles; business settings; audit log write and read; platform tenant list, suspend and reactivate; email sending through a provider port (dev: console/Mailpit) |
| Frontend   | Session store and token refresh, route protection, business/branch switcher, user menu; onboarding wizard; Settings area (business profile, branches, team and invitations, roles and permission matrix editor, audit log viewer); i18n with `next-intl` (en/si/ta scaffolding); data table, dialog, select and form-field primitives                                                                                                                                                                                         |
| API        | `/auth/*`, `/tenants/current`, `/branches`, `/users`, `/users/invitations`, `/roles`, `/permissions`, `/settings`, `/audit-logs`, `/platform/tenants`                                                                                                                                                                                                                                                                                                                                                                         |
| Testing    | Auth e2e (rotation, reuse detection, lockout, enumeration-safe responses); permission matrix tests; isolation tests for all new tables; Playwright: sign in → switch tenant → invite member                                                                                                                                                                                                                                                                                                                                   |
| Acceptance | An owner can sign up, onboard a business, add a branch, invite a receptionist limited to that branch, and the receptionist sees only what the role allows. A second tenant's data is never visible (automated). Last-owner protection holds. Every change appears in the audit log.                                                                                                                                                                                                                                           |

**Phase 1 status**

| Area     | Done                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database | Migration `20261219120000_phase1_core_platform`: auth sessions, verification tokens, audit log (append-only triggers), business and branch settings, all with RLS; `salon_system` role (`BYPASSRLS`, not a superuser) created by the Docker init script and `scripts/db` for hosted databases                                                                                                                                                                                                                                                       |
| API      | Modules `auth`, `tenants`, `branches`, `users`, `access-control`, `audit`, `mail`, `platform`. Sign-up by emailed link, sign-in with lockout, rotating refresh cookie with reuse detection, switch business, invitations, email verification, password reset; private by default with `@Public`/`@Authenticated`/`@RequirePermissions`; anti-escalation and last-owner protection; keyset-paginated audit log; `THROTTLE_ENABLED` (must stay on in production); `pnpm --filter @salon/api platform:grant <email> SUPER_ADMIN\|PLATFORM_ADMIN\|none` |
| Web      | In-memory session store with single-flight refresh, session-gated route groups, business and branch switchers, user menu, account page, onboarding wizard, Settings (business, branches, team, roles with permission matrix, audit log), platform tenants page; `next-intl` with `en-LK` catalogue and `si-LK`/`ta-LK` falling back to English; dialog, select, table, checkbox, tabs and form-field primitives                                                                                                                                     |
| Tests    | API e2e: auth flows, core platform (onboarding → confinement → suspension), route access rules for every endpoint, tenant isolation for every new table; web unit and component tests; Playwright journey (sign up → onboard → branch → invite receptionist → switch business → receptionist sees one branch) against the API and Mailpit                                                                                                                                                                                                           |

**Deferred**: Sinhala and Tamil translations (keys fall back to English), branch-level settings UI, a platform admin UI for granting platform roles (a CLI script for now).

---

## Phase 2: Core salon operations

**Objectives**: run the day: clients, staff, services, calendar.

|            |                                                                                                                                                                                                                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Modules    | `customers`, `employees`, `services` (incl. resources), `appointments`                                                                                                                                                                                                                                                         |
| Depends on | Phase 1                                                                                                                                                                                                                                                                                                                        |
| DB changes | customers (+ consent, notes, merge), employees, skills, shifts, leave, attendance, business hours, closures, resources, service categories/services/branch prices/add-ons, appointments, appointment services (exclusion constraint on employee and resource time ranges), status history, file attachments (Supabase Storage) |
| Backend    | Customer CRUD + phone-normalised search + merge; staff profiles, rosters, leave; service catalogue; availability engine (hours, shifts, leave, existing bookings, resources); booking, reschedule, cancel, no-show, check-in, complete; status history; domain events (`appointment.booked`, …)                                |
| Frontend   | Clients list and profile (history, notes, consent); staff management and rosters; service catalogue; **calendar** (day/resource view, week view, drag-to-reschedule), quick booking sheet, walk-ins                                                                                                                            |
| Testing    | Availability engine unit tests (timezone edges); concurrency test proving no double booking; Playwright booking flow on tablet viewport                                                                                                                                                                                        |
| Acceptance | A receptionist books a multi-service appointment with two staff in under 30 seconds; overlapping bookings are rejected by the database even under concurrent requests.                                                                                                                                                         |

## Phase 3: Sales & revenue

|            |                                                                                                                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modules    | `sales` (POS, invoices, payments, discounts, gift vouchers, cash drawer), `reports` (daily sales)                                                                                                                         |
| Depends on | Phase 2. Decision on offline POS (G-9) made before starting.                                                                                                                                                              |
| DB changes | document sequences, invoices, items, taxes, payments, allocations, payment methods, refunds/credit notes, gift vouchers, cash drawer sessions, tips; immutability triggers                                                |
| Backend    | Checkout from appointment or walk-in; tax and service charge engine (tenant-configured); split and partial payments; void and refund with reasons; idempotency keys; gap-free numbering; invoice PDF/print; day-end close |
| Frontend   | POS screen (tablet-first), receipt print view, invoice list and detail, payments, day-end close, daily sales report                                                                                                       |
| Acceptance | Invoice totals are reproducible from stored lines; numbers are gap-free per branch under concurrent checkouts; issued invoices can't be edited (DB-enforced).                                                             |

## Phase 4: Employee compensation

|            |                                                                                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modules    | `commissions`, `payroll`                                                                                                                                                                                                |
| DB changes | commission rules, commissions, payroll periods, payrolls, payroll items, salary structures, advances                                                                                                                    |
| Backend    | Rule engine (service/category/employee, fixed/percent, tiers); commissions generated on payment, reversed on refund; payroll run → review → approve → lock; configurable statutory deductions (EPF/ETF as tenant rules) |
| Frontend   | Commission rules editor, staff commission statements ("my commissions" for stylists), payroll run wizard, payslip view                                                                                                  |
| Acceptance | Changing a rule doesn't alter past commissions; a locked payroll is immutable; totals reconcile with sales.                                                                                                             |

## Phase 5: Packages, memberships, loyalty

|            |                                                                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modules    | `packages`, `memberships`, `loyalty`                                                                                                                 |
| DB changes | packages, package services, customer packages, usages, membership plans, customer memberships, loyalty programme and ledger                          |
| Backend    | Sell via POS; redeem sessions at checkout; expiry; membership discounts applied by the pricing engine; points earn and burn as an append-only ledger |
| Acceptance | Package balances always equal purchases minus usages; the loyalty balance is derivable from the ledger.                                              |

## Phase 6: Inventory

|            |                                                                                                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modules    | `inventory`, `suppliers`                                                                                                                                                                        |
| DB changes | product categories, products, batches/expiry, suppliers, purchase orders and items, goods receipts, stock movements (append-only), stock balances, adjustments, transfers                       |
| Backend    | PO lifecycle; receiving (partial); stock-out on retail sale (POS port) and on service consumption (recipes per service); adjustments with reasons; transfers between branches; low-stock alerts |
| Acceptance | Stock balance = sum of movements (verified by a reconciliation test); negative stock policy is configurable.                                                                                    |

## Phase 7: Finance & analytics

|            |                                                                                                                                                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modules    | `expenses`, `reports`, `dashboard`                                                                                                                                                                                |
| DB changes | expense categories, expenses (with receipt attachments); summary tables / materialised views                                                                                                                      |
| Backend    | Expense CRUD; P&L by branch and period; sales by service/staff/branch; payment method mix; commission and payroll cost; stock valuation; CSV/XLSX export (permission-checked, audited); tenant data export (G-12) |
| Frontend   | Real dashboard KPIs (replacing the Phase 0 placeholders), report pages with charts, export                                                                                                                        |
| Acceptance | Report figures reconcile with source documents in automated tests; reports respect branch access and the tenant timezone.                                                                                         |

## Phase 8: Automation & integrations

|            |                                                                                                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modules    | `notifications`, `marketing`                                                                                                                                                                                                |
| Infra      | Redis + BullMQ worker process (same codebase); transactional outbox                                                                                                                                                         |
| Backend    | Templates per locale; reminders and confirmations from appointment events; SMS and WhatsApp providers behind ports; email; delivery tracking; campaigns to segments with consent and opt-out handling; in-app notifications |
| Acceptance | No message is sent without consent; retries are idempotent; a provider outage doesn't block bookings.                                                                                                                       |

## Phase 9: Advanced features

Multi-branch consolidated operations (transfers, cross-branch clients), advanced reporting, customer portal and **online booking** (public, rate-limited, with deposits), waitlist, platform support-access tooling, **SaaS subscription billing** (plans, limits, invoices for tenants), and an optional mobile app (the API is already client-agnostic).

---

## Recommended next step

Start **Phase 2** with customers (CRUD, phone-normalised search), then the service catalogue and staff profiles, then the availability engine and booking. Each new tenant table follows the Phase 1 pattern: a migration with RLS and grants, an isolation test, a permission in the shared catalogue, and audit entries for changes.
