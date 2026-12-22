# 16 — Testing Strategy

## Levels and tools

| Level                   | Tool                                     | Location                                     | Runs                                |
| ----------------------- | ---------------------------------------- | -------------------------------------------- | ----------------------------------- |
| Unit (shared contracts) | Vitest                                   | `packages/shared/src/**/*.spec.ts`           | `pnpm test`                         |
| Unit (API)              | Vitest                                   | `apps/api/src/**/*.spec.ts`, beside the code | `pnpm test`                         |
| API e2e / integration   | Vitest + Supertest + Nest testing module | `apps/api/test/**/*.e2e-spec.ts`             | `pnpm test:e2e`                     |
| Database / RLS          | Vitest against real PostgreSQL           | `apps/api/test/tenant-isolation.e2e-spec.ts` | `pnpm test:e2e` with DB env vars    |
| Component (web)         | Vitest + Testing Library + jsdom         | `apps/web/src/**/*.test.tsx`                 | `pnpm test`                         |
| Browser e2e             | Playwright (desktop Chrome + Pixel 7)    | `apps/web/e2e/*.spec.ts`                     | `pnpm --filter @salon/web test:e2e` |

Vitest everywhere is deliberate: NestJS 12 scaffolds it, it's ESM-native, and one runner means one mocking API (`vi.fn()`).

## What each level must cover

- **Unit**: pure logic and its edge cases: env parsing, error mapping, pricing and tax maths (Phase 3), availability (Phase 2), commission rules (Phase 4), member discounts and points maths (Phase 5), quantity maths, first-expiry-first-out allocation and receipt status (Phase 6). Fast, with no I/O.
- **API e2e**: the real HTTP pipeline (`configureApp()` is shared with `main.ts`): routing and versioning, envelope, validation errors, auth and permission failures, status codes. One happy path and the important failure paths per endpoint.
- **Database tests**: anything the database enforces: RLS isolation, composite FKs, exclusion constraints, immutability triggers, sequence gaps. They run against a real migrated PostgreSQL, never mocks.
- **Component**: behaviour a user can observe: validation messages, disabled states, empty and error rendering. Query by role and label, not by class names.
- **Browser e2e**: a few critical journeys per phase (sign in, book, check out) at desktop and mobile sizes.

## Database for tests

`apps/api/test/setup-env.ts` points the app at:

| Variable                      | Role               | Purpose                                   |
| ----------------------------- | ------------------ | ----------------------------------------- |
| `TEST_DATABASE_URL`           | `salon_app`        | What the API uses at runtime; RLS applies |
| `TEST_SYSTEM_DATABASE_URL`    | `salon_system`     | Sign-in, onboarding and platform paths    |
| `TEST_MIGRATION_DATABASE_URL` | owner (`postgres`) | Arranging fixtures and cleanup only       |

Without them, database suites are **skipped**, not faked, and the readiness test asserts the 503 path instead. Locally (Docker running):

```bash
pnpm docker:up
# the init script creates the salon_test database and the salon_app role
MIGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/salon_test pnpm --filter @salon/api exec prisma migrate deploy
TEST_DATABASE_URL=postgresql://salon_app:salon_app_dev_password@localhost:5432/salon_test \
TEST_SYSTEM_DATABASE_URL=postgresql://salon_system:salon_system_dev_password@localhost:5432/salon_test \
TEST_MIGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/salon_test \
pnpm test:e2e
```

CI runs the same steps against a PostgreSQL 17 service container (it enables the `salon_system` login first). The test setup turns rate limiting off (`THROTTLE_ENABLED=false`) and captures email in memory (`MAIL_TRANSPORT=memory`).

Test data rules: every test creates its own users and tenants with unique emails and slugs, so suites can run against a database that already holds earlier runs (audit rows can't be deleted). Suites never depend on seed data except the permission catalog. Mock data is never written to a non-test database.

## Phase 9 verification record (online booking slice)

Run on the Phase 9 online-booking codebase (Windows 10, Node 22, Docker PostgreSQL 17):

| Check                | Command                                                                                     | Result                                                                                                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full gate            | `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                             | ✅ format, lint, typecheck; shared 157, API 165, web 86 tests                                                                                                                                                                             |
| API e2e with DB      | `pnpm test:e2e` with the three `TEST_*` variables                                           | ✅ 333 passed: online booking acceptance suite (20), tenant isolation incl. the Phase 9 tables, route access (8 new public routes: the booking page API, the manage link, the public waitlist and the payment notice), all earlier suites |
| Schema drift         | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | ✅ none on `salon_test` and on the development database after `prisma migrate deploy`                                                                                                                                                     |
| Built API starts     | `pnpm build` then `node dist/main.js`                                                       | ✅ starts with 5 sweeps; 13 online booking, waitlist and payment notice paths in `/api/docs-json`                                                                                                                                         |
| Web production build | `pnpm --filter @salon/web build`                                                            | ✅ `/book/[slug]`, `/book/[slug]/booking`, `/pay/test`, `/settings/online-booking`, `/appointments/waitlist`, `/sales/deposits`                                                                                                           |

What the suites prove for Phase 9: the public API shows only the services offered online and free times, and a business that doesn't take bookings online answers 404 (existing bookings stay viewable); bookings inside the lead time, from bots, or beyond 3 upcoming per mobile number are refused; two clients racing for one time get one booking and a 409 `SLOT_TAKEN`; a deposit holds the time until a correctly signed notice with the right amount arrives, repeated notices change nothing, a bad signature is refused, unpaid holds are released by the sweep, and a late payment is kept and the desk told; deposits are used at the till only for their client and up to what is left (the database also refuses more than was paid), restored by a void, and refunded only when paid; the client's link opens and cancels only their booking and honours the cut-off; a freed time offers the slot to the first waiting clients and booking them closes the entry; another business sees none of it.

## Phase 7 verification record

Run on the Phase 7 codebase (Windows 10, Node 22, Docker PostgreSQL 17 and Mailpit):

| Check                            | Command                                                                                     | Result                                                                                                                                                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full gate                        | `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                             | ✅ format, lint, typecheck; shared 123, API 130, web 81 tests                                                                                                                                                             |
| API e2e with DB                  | `pnpm test:e2e` with the three `TEST_*` variables                                           | ✅ 277 passed: Phase 7 acceptance suite (15), tenant isolation incl. the 3 Phase 7 tables, route access (the signed file route is the one new public route), all earlier suites                                           |
| Reports reconcile with documents | part of the e2e suite                                                                       | ✅ P&L net sales = daily sales report; product cost = units sold × receipt cost; commissions = staff costs report; expenses = those recorded; stock value = inventory stock values (and nothing before the first receipt) |
| Schema drift                     | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | ✅ none on `salon_test`                                                                                                                                                                                                   |
| Built API starts                 | `pnpm build` then `node dist/main.js`                                                       | ✅ starts; 26 expense, report, dashboard and data-export paths in `/api/docs-json`                                                                                                                                        |
| Web production build             | `pnpm --filter @salon/web build`                                                            | ✅ `/expenses`, `/reports/*` (7 reports), `/settings/data`                                                                                                                                                                |

What the suites prove for Phase 7: expenses need `expenses.view` / `expenses.manage`, keep to the member's branches, refuse future dates, unknown categories and zero amounts, and freeze once void (also in the database); receipts are accepted by content, not name, refused above 5 MB, opened only through a signed link, and kept with a void expense; every report figure in the acceptance suite is checked against the invoices, stock received and sold, commissions and expenses created in the test; a branch manager's reports and dashboard cover their branch only and they cannot open financial reports; CSV and Excel exports contain the report's figures, are audited and need `reports.export`; the dashboard fills only the sections the role may see; the data export is owner-only, audited, and holds this business's rows and receipts and nothing of another business.

The Swagger CLI plugin runs only in the Nest build, not under Vitest, so `node dist/main.js` remains part of the record: it caught response DTO properties with indexed types (`Report['field']`), which need an explicit `@ApiProperty({ type: Object })`.

## Phase 6 verification record

Run on the Phase 6 codebase (Windows 10, Node 22, Docker PostgreSQL 17 and Mailpit):

| Check                       | Command                                                                                                                             | Result                                                                                                                                                                                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full gate                   | `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                                     | ✅ format, lint, typecheck; shared 108, API 111, web 67 tests                                                                                                                                                                                                                                     |
| API e2e with DB             | `pnpm test:e2e` with the three `TEST_*` variables                                                                                   | ✅ 256 passed: Phase 6 acceptance suite (22), tenant isolation incl. all 15 Phase 6 tables, earlier suites                                                                                                                                                                                        |
| Stock balance = Σ movements | part of the e2e suite                                                                                                               | ✅ for every product and branch of the business, the balance equals the sum of its movements and the last movement's `balance_after`; raw `UPDATE`s of movements as the database owner fail; six concurrent sales of 3 units from a stock of 9: three succeed, three get 422 `INSUFFICIENT_STOCK` |
| Schema drift                | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (`MIGRATION_DATABASE_URL` per database) | ✅ none on `salon_test`                                                                                                                                                                                                                                                                           |
| Built API starts            | `pnpm build` then `node dist/main.js`                                                                                               | ✅ starts; all 29 inventory and supplier paths are in `/api/docs-json`                                                                                                                                                                                                                            |
| Web production build        | `pnpm --filter @salon/web build`                                                                                                    | ✅ all new routes build (`/inventory`, `/inventory/products`, `/inventory/purchasing`, `/inventory/transfers`, `/inventory/movements`, `/inventory/suppliers`, `/inventory/setup`)                                                                                                                |

What the suites prove for Phase 6: catalogue, supplier and stock endpoints refuse members without the right key; a purchase order is drafted, edited, placed, received in parts (refusing products not on the order and quantities beyond it), closed or cancelled, and a replayed receipt books nothing twice; batch-tracked products need a batch and expiry, and sales take the earliest expiry first; a retail sale takes its products and its services' recipes out of stock, refused beyond the balance unless the business allows negative stock, while consumption is never blocked; voids put everything back and refunds restock only what the user chose; adjustments and counts record reasons and refuse no-op or over-stock changes; low-stock alerts honour branch reorder levels; transfers are received only by a member of the destination and called back only from the source; another business sees and changes nothing.

## Phase 5 verification record

Run on the Phase 5 codebase (Windows 10, Node 22, Docker PostgreSQL 17 and Mailpit):

| Check                                    | Command                                                                                                                             | Result                                                                                                                                                                                                                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full gate                                | `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                                     | ✅ format, lint, typecheck; shared 92, API 111, web 65 tests                                                                                                                                                                                                                    |
| API e2e with DB                          | `pnpm test:e2e` with the three `TEST_*` variables                                                                                   | ✅ 214 passed: Phase 5 acceptance suite (19), tenant isolation incl. all 9 Phase 5 tables, earlier suites                                                                                                                                                                       |
| Package balances = purchases − usages    | part of the e2e suite                                                                                                               | ✅ for every package item of the business, `used` equals the sum of its usage rows and never exceeds the sessions bought; raw `UPDATE`s of `used` and of usage rows as the database owner fail; two concurrent checkouts asking for 3 of 4 sessions: one succeeds, one gets 422 |
| Points balance derivable from the ledger | part of the e2e suite                                                                                                               | ✅ replaying every ledger row of the business gives each row's `balance_after` and each client's API balance; `UPDATE`s fail; a raw redemption beyond the balance is refused by the trigger (isolation suite)                                                                   |
| Schema drift                             | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (`MIGRATION_DATABASE_URL` per database) | ✅ none on `salon` and `salon_test`                                                                                                                                                                                                                                             |
| Built API starts                         | `pnpm build` then `node dist/main.js`                                                                                               | ✅ starts; all 14 package, membership and loyalty paths are in `/api/docs-json`                                                                                                                                                                                                 |
| Web production build                     | `pnpm --filter @salon/web build`                                                                                                    | ✅ all new routes build (`/packages`, `/packages/clients`, `/packages/memberships`, `/packages/loyalty`)                                                                                                                                                                        |

What the suites prove for Phase 5: packages and memberships are sold only to a client and become usable once paid; a session is used at checkout as a zero-priced service line recording who did the work, refused when it is the wrong service, discounted, someone else's, pending or used up (lines of one cart counted together); voids give sessions and points back and refuse to void a used package; refunding a package or membership cancels it; the member discount is priced by the shared engine on services only (and `expectedTotal` matches it); an early renewal starts after the current membership; points are earned only while the programme is on, on what was paid in money, spent in whole points within the balance and minimum, and taken back in proportion to refunds; merges move points; another business sees nothing.

**Bugs found by the e2e suite**: selling a package failed with a 500 because the nested `createMany` of its sessions passed `tenant_id` (the same Prisma composite-relation pitfall as in Phase 4; the items are now created in a second statement); and the guard trigger on clients' packages built its list of changeable columns with `text[] || 'expires_on'`, which PostgreSQL reads as an array literal, so activating a paid package failed. Both are fixed, and the migration was corrected before it left development.

## Phase 4 verification record

Run on the Phase 4 codebase (Windows 10, Node 22, Docker PostgreSQL 17 and Mailpit):

| Check                              | Command                                                                                                                             | Result                                                                                                                                                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full gate                          | `pnpm check`                                                                                                                        | ✅ format, lint, typecheck; shared 77, API 111, web 58 tests                                                                                                                                                                 |
| API e2e with DB                    | `pnpm test:e2e` with the three `TEST_*` variables                                                                                   | ✅ 181 passed: Phase 4 acceptance suite (21), tenant isolation incl. all 10 Phase 4 tables, earlier suites                                                                                                                   |
| Rule changes don't rewrite history | part of the e2e suite                                                                                                               | ✅ after a category rule goes from 15% to 20%, the earlier haircut keeps 375.00 at 15.0000 and the next one earns 500.00 at 20.0000                                                                                          |
| Totals reconcile with sales        | part of the e2e suite                                                                                                               | ✅ per person, commissionable sales equal the daily sales report's staff net sales less credited amounts; summary total equals the sum of every ledger row                                                                   |
| Locked payroll immutable           | part of the e2e suite                                                                                                               | ✅ API delete and reopen refused (409); raw `UPDATE`s and `DELETE` as the database owner on the run, its payslips, its lines and the paid-out commissions all fail                                                           |
| Schema drift                       | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (`MIGRATION_DATABASE_URL` per database) | ✅ none on `salon` and `salon_test`                                                                                                                                                                                          |
| Built API starts                   | `pnpm build` then `node dist/main.js`                                                                                               | ✅ starts; all 22 commission and payroll paths are in `/api/docs-json`                                                                                                                                                       |
| Web production build               | `pnpm --filter @salon/web build`                                                                                                    | ✅ all new routes build (`/commissions`, `/commissions/rules`, `/commissions/mine`, `/commissions/staff/[id]`, `/payroll`, `/payroll/setup`, `/payroll/payslips`, `/payroll/runs/[id]`, `/payroll/payslips/[id]` print view) |

What the suites prove for Phase 4: the most specific rule decides a line's commission and tiers are progressive on the month's sales (unit, shared engine; e2e); commissions and tips are earned only when an invoice is paid in full and are taken back in proportion to refunds and in full on voids, in the sale's own transaction; staff see only their own statement and payslips (once locked); payroll staff cannot approve; approval refuses figures that changed since review; locking pays out each ledger entry once and books advance recoveries; commission refunded after payout is deducted in the next run; another business sees nothing.

**Bug found by the e2e suite**: creating a rule with tiers or a salary structure with lines failed with a 500 because the nested `create` passed `tenant_id` on child rows whose tenant comes from the composite relation; Prisma rejects it at runtime though it type-checks. Nested creates now omit it.

## Phase 3 verification record

Run on the Phase 3 codebase (Windows 10, Node 22, Docker PostgreSQL 17 and Mailpit):

| Check                                                      | Command                                                                                                                             | Result                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full gate                                                  | `pnpm check`                                                                                                                        | ✅ format, lint, typecheck; shared 52, API 111, web 52 tests                                                                                                                                                                                                                                                      |
| API e2e with DB                                            | `pnpm test:e2e` with the three `TEST_*` variables                                                                                   | ✅ 147 passed: Phase 3 acceptance suite (17), tenant isolation incl. all 15 Phase 3 tables, earlier suites                                                                                                                                                                                                        |
| Totals reproducible from stored lines                      | part of the e2e suite                                                                                                               | ✅ each invoice's subtotal, discount, service charge, tax and total recomputed from its stored lines with the shared engine; a row whose totals don't match its lines is rejected at commit                                                                                                                       |
| Gap-free numbers under concurrency                         | part of the e2e suite                                                                                                               | ✅ 10 simultaneous checkouts at one branch: numbers 000001–000010, none skipped or repeated                                                                                                                                                                                                                       |
| Issued invoices immutable                                  | part of the e2e suite                                                                                                               | ✅ raw `UPDATE`s as the database owner on an issued invoice's total, lines, taxes and payments all fail; the isolation suite does the same for every append-only table and shows the app role cannot delete or rewrite them                                                                                       |
| Schema drift                                               | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (`MIGRATION_DATABASE_URL` per database) | ✅ none on `salon` and `salon_test`                                                                                                                                                                                                                                                                               |
| Built API starts                                           | `nest start`                                                                                                                        | ✅ after a fix: the first start failed building the OpenAPI document (see below); all 21 sales and report paths are in `/api/docs-json`                                                                                                                                                                           |
| Web production build                                       | `pnpm --filter @salon/web build`                                                                                                    | ✅ all new routes build (`/pos`, `/sales`, `/sales/invoices/[id]`, `/sales/invoices/[id]/receipt`, `/sales/cash-drawer`, `/sales/gift-vouchers`, `/reports`, `/settings/sales`)                                                                                                                                   |
| Playwright POS, booking and smoke (tablet 1180×820, touch) | `E2E_JOURNEY=1 pnpm --filter @salon/web test:e2e --project=desktop --workers=1`                                                     | ✅ POS checkout (walk-in from the queue, 10% service charge and 18% VAT → 3,245.00, cash 5,000 → change 1,755.00, receipt opens without the app shell, invoice listed under Sales) and the booking flow pass; the Phase 1 sign-up journey needs the API on :4000 itself sending mail to Mailpit and was not rerun |

What the suites prove for Phase 3: the pricing engine's rounding, discounts, service charge, inclusive and exclusive tax and refund splits (unit, shared by the API and the till); a replayed `Idempotency-Key` returns the first result and a reused key with a different body is refused; a total the cashier didn't see is refused (`TOTAL_CHANGED`); discounts, voids and refunds need their own permissions; cash needs an open drawer; refunds can't exceed what was paid per method; a voided invoice reverses its payments; vouchers can't be spent past their balance; the day-end close and the daily report reconcile with the invoices; another business sees nothing.

**Lesson: start the built API.** The Swagger CLI plugin only runs in `nest build`, not under Vitest, so no test builds the OpenAPI document as production does. A response DTO property typed as an indexed type (`Receipt['business']`) got no schema type and crashed `SwaggerModule.createDocument` at startup, while every suite passed. Such properties now carry an explicit `@ApiProperty({ type: Object })`. Starting the built API is part of each phase's verification.

## Phase 2 verification record

Run on the Phase 2 codebase (Windows 10, Node 22, Docker PostgreSQL 17 and Mailpit):

| Check                                                              | Command                                                                                     | Result                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full gate                                                          | `pnpm check`                                                                                | ✅ format, lint, typecheck; shared 31, API 106, web 38 tests                                                                                      |
| API e2e with DB                                                    | `pnpm test:e2e` with the three `TEST_*` variables                                           | ✅ 110 passed: Phase 2 acceptance suite (26), tenant isolation incl. all 18 Phase 2 tables, route access rules for every endpoint, earlier suites |
| No double booking under concurrency                                | part of the e2e suite                                                                       | ✅ 8 simultaneous bookings of one slot: exactly one 201, seven 409 `SLOT_TAKEN`, one blocking line in the database                                |
| Schema drift                                                       | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | ✅ none on `salon` and `salon_test` (exclusion constraints and expression indexes included)                                                       |
| Web production build                                               | `pnpm --filter @salon/web build`                                                            | ✅ all routes prerendered (`/customers/[id]` partially)                                                                                           |
| Playwright booking flow (tablet 1180×820, touch) + Phase 1 journey | `E2E_JOURNEY=1 pnpm --filter @salon/web test:e2e booking journey --project=desktop`         | ✅ 6 passed; the two-service, two-staff booking completes in under 30 s                                                                           |
| Playwright smoke (desktop, mobile)                                 | `pnpm --filter @salon/web test:e2e smoke`                                                   | ✅ 4 passed                                                                                                                                       |

What the suites prove for Phase 2: availability engine across DST changes and with several staff and resources (unit); roster rules (unit); bookings rejected outside opening hours, on closures, outside rosters and for unqualified staff unless overridden; overlapping lines for one person or one resource rejected by the exclusion constraints; stale reschedules rejected; status transitions enforced and recorded; beauticians see only their own appointments; another business sees nothing (404 and empty lists).

Against a cold `next dev` server the first visit to a route can take longer than Playwright's 5-second expect timeout, and running the booking and journey specs in parallel slowed one `POST /tenants` to several seconds on the test machine. Warm runs pass; the booking spec allows a long first navigation (not part of the timed part).

## Phase 1 verification record

Run on the Phase 1 codebase (Windows 10, Node 22, Docker PostgreSQL 17 and Mailpit):

| Check                                        | Command                                           | Result                                                                                                        |
| -------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Full gate                                    | `pnpm check`                                      | ✅ format, lint, typecheck; shared 8, API 84, web 29 tests                                                    |
| API e2e with DB                              | `pnpm test:e2e` with the three `TEST_*` variables | ✅ 63 passed: HTTP pipeline, auth flows, core platform, route access rules, tenant isolation (all new tables) |
| Web production build                         | `pnpm --filter @salon/web build`                  | ✅ all routes prerendered                                                                                     |
| Playwright smoke + journey (desktop, mobile) | `E2E_JOURNEY=1 pnpm --filter @salon/web test:e2e` | ✅ 9 passed, 5 skipped (the journey runs on desktop only)                                                     |

The journey needs the API running with `MAIL_TRANSPORT=smtp` pointed at Mailpit (`docker compose --profile mail up -d`), because it reads sign-up and invitation links from Mailpit's API. Without `E2E_JOURNEY=1` it is skipped, so `test:e2e` still works with only the web dev server. It is not in CI yet.

## Phase 0 verification record

Commands actually executed on the Phase 0 codebase (Windows 10, Node 22.13, pnpm 10.33):

| Check                    | Command                                               | Result                                                             |
| ------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------ |
| Prisma schema validates  | `pnpm db:validate`                                    | ✅ valid                                                           |
| Prisma client generates  | `pnpm db:generate`                                    | ✅                                                                 |
| Shared unit tests        | `pnpm --filter @salon/shared test`                    | ✅ 8 passed                                                        |
| API unit tests           | `pnpm --filter @salon/api test`                       | ✅ 18 passed                                                       |
| API e2e (no DB)          | `pnpm test:e2e`                                       | ✅ 7 passed, 6 skipped (DB suite)                                  |
| Web unit/component tests | `pnpm --filter @salon/web test`                       | ✅ 12 passed                                                       |
| Typecheck                | `pnpm typecheck`                                      | ✅ all packages                                                    |
| Lint                     | `pnpm lint`                                           | ✅ all packages                                                    |
| API build + start        | `pnpm --filter @salon/api build && node dist/main.js` | ✅ `/api/v1/health` 200, `/api/docs` 200, readiness 503 without DB |
| Web production build     | `pnpm --filter @salon/web build`                      | ✅ 3 static routes + `/` redirect                                  |
| Full gate                | `pnpm check` and `pnpm build` (root)                  | ✅ exit 0                                                          |

Database-backed checks, run against the Docker PostgreSQL 17 database:

| Check                                                                              | Result                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `prisma migrate deploy` on `salon` and `salon_test`                                | ✅ applied `20261219000000_init_platform_core`                      |
| Drift: `prisma migrate diff --from-config-datasource --to-schema …`                | ✅ empty, so Prisma won't drop hand-written RLS, CHECKs or grants   |
| `prisma db seed`                                                                   | ✅ 13 permissions                                                   |
| RLS enabled / policies                                                             | ✅ 9 of 9 tables; policies scoped to `salon_app`                    |
| API e2e with DB (`TEST_DATABASE_URL` set)                                          | ✅ 13 passed: HTTP suite (readiness 200) + 6 tenant-isolation tests |
| Boot role check, `salon_app`, `enforce`                                            | ✅ starts; readiness `database: up`                                 |
| Boot role check, `postgres`, `enforce`                                             | ✅ refuses to start ("bypasses row-level security")                 |
| Playwright smoke (`pnpm --filter @salon/web test:e2e`, Chromium desktop + Pixel 7) | ✅ 5 passed, 1 skipped (mobile-only test on the desktop project)    |

## CI gates

`.github/workflows/ci.yml` runs on every push and PR: install (frozen lockfile) → format check → lint → typecheck → unit tests → Prisma validate → migrate a fresh Postgres → API e2e including RLS → builds. A red pipeline blocks merging.

## Coverage

Coverage is reported (`pnpm --filter @salon/api test:cov`) but not gated in Phase 0. From Phase 1, service modules aim for ≥ 80% line coverage. The goal is the important paths, not the number: every bug fix adds a test that fails without the fix.
