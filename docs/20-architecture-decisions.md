# 20 — Architecture Decision Records

Format: context → decision → consequences. Status is _Accepted_ unless noted. Add new ADRs at the end; supersede rather than edit accepted ones.

---

## ADR-001: Modular monolith, not microservices

**Context.** One small team, one product, strongly related data (an appointment becomes an invoice, which generates commissions and stock movements). Many operations need ACID transactions across those concepts.

**Decision.** A single NestJS application with strict module boundaries ([10](10-backend-architecture.md)). Background workers (Phase 8) run the same codebase as a second process type.

**Consequences.** Simple deployment, local transactions, easy refactoring. Boundaries must be enforced by convention, lint rules and review, not the network. A module can be extracted later if a real scaling or team need appears.

## ADR-002: Shared schema multi-tenancy with PostgreSQL RLS

**Context.** Many small tenants at SME price points; the brief requires real isolation, not just `WHERE tenant_id = …`.

**Decision.** One schema; `tenant_id` on tenant-owned tables; composite FKs `(tenant_id, id)`; RLS policies keyed on a transaction-local `app.tenant_id` setting; the API connects as a restricted `salon_app` role and refuses to start if that role can bypass RLS ([05](05-multi-tenancy-design.md)).

**Alternatives.** Database-per-tenant and schema-per-tenant: rejected for cost and operational load. App-only filtering: rejected as unsafe.

**Consequences.** Every tenant-owned query must run inside a transaction (`withTenant`). That's a small overhead and also a natural unit of work. Cross-tenant operations need the explicit system client (Phase 1). Each migration must add policies and grants (checklist in [19](19-module-development-guidelines.md)).

## ADR-003: Authentication owned by the NestJS API (no Supabase Auth)

**Context.** The brief asks for one auth system and for NestJS to own authorization. Our model (global users, tenant memberships, per-tenant roles, branch access) lives in our schema.

**Decision.** Email/password auth in the API: argon2id, 15-minute JWT access tokens in memory, rotating opaque refresh tokens hashed in the database and sent as a `SameSite=Strict` HttpOnly cookie ([08](08-authentication-authorization.md)). Supabase Auth is not used.

**Consequences.** More code to own (well-understood patterns). No dependency on Supabase's auth schema, so we stay portable. Social or OTP login, if needed, is added as another method in the same system.

## ADR-004: Supabase as managed PostgreSQL only; no browser access to data

**Context.** Supabase offers a Data API (PostgREST) and client SDKs that let browsers query tables directly. That would bypass API business rules.

**Decision.** The app uses Supabase as PostgreSQL (and later Storage via server-issued signed URLs). The migration revokes all grants from `anon` and `authenticated`, and RLS denies them by default. Disable the Data API in each project. No Supabase keys ship to the browser.

**Consequences.** All access is mediated by the API. Supabase is replaceable by any PostgreSQL 17 host.

## ADR-005: Prisma 7 with driver adapter; hand-written SQL for what Prisma can't express

**Context.** We want a typed client and migration history, plus RLS, CHECK constraints, exclusion constraints and triggers, which Prisma's schema language doesn't model.

**Decision.** Prisma 7.10 (last stable; npm `latest` points to an 8.0 RC) with `@prisma/adapter-pg`, the client generated into `src/generated/prisma` (ESM). Hand-written SQL is appended to the generated migration file. Verified: Prisma reports **no drift** for policies, CHECKs and grants (`migrate diff` is empty after applying), so later migrations won't drop them.

**Consequences.** Reviewers must read the migration SQL, not just the schema diff. Upgrade to Prisma 8 once it is stable, as a dedicated PR.

## ADR-006: Platform roles as a user column; tenant roles as data

**Context.** Mixing platform roles (no tenant) and tenant roles in one `roles` table requires nullable `tenant_id`. That weakens uniqueness (NULLs are distinct), composite FKs and RLS policies.

**Decision.** `users.platform_role` (enum `SUPER_ADMIN | PLATFORM_ADMIN`) with permissions defined in code; `roles`, `role_permissions` and `user_roles` always carry a non-null `tenant_id`. Permissions are a code-defined catalog seeded into `permissions`.

**Consequences.** Platform role permissions change by code release, not by UI. That's acceptable for two internal roles. Tenant RBAC stays fully configurable and is cleanly isolated.

## ADR-007: Branch access per membership

**Context.** Staff are often restricted to certain branches.

**Decision.** `tenant_memberships.all_branches` plus a `membership_branches` list, enforced in the API (not RLS).

**Consequences.** Simple to explain and administer. A per-branch role ("manager here, receptionist there") isn't supported in v1. It can be added by moving `branch_id` onto `user_roles` if customers need it.

## ADR-008: Monorepo with pnpm workspaces; shared contracts package

**Decision.** `apps/api`, `apps/web`, `packages/shared` (types and constants, built to ESM), `packages/config`. pnpm recursive scripts; no Turborepo yet. `minimumReleaseAge: 1440` and a build-script allow-list as supply-chain controls.

**Consequences.** Atomic cross-app changes; one lockfile. `@salon/shared` must be built before the apps (root scripts handle it). Add Turborepo when build times warrant caching.

## ADR-009: TypeScript 6.0 pinned; ESLint over oxlint

**Context.** TypeScript 7 (native compiler) is out, but `typescript-eslint` supports `<6.1` and NestJS decorator-metadata tooling isn't validated on it. The NestJS 12 scaffold ships oxlint; the brief asks for ESLint.

**Decision.** `typescript ~6.0` workspace-wide; ESLint 10 + typescript-eslint everywhere, shared presets.

**Consequences.** Revisit TS 7 in Phase 2 (faster type checking). Oxlint can be reconsidered as a fast pre-pass.

## ADR-010: class-validator DTOs in the API, Zod in the web app

**Context.** Sharing Zod schemas between both apps is tempting, but `@nestjs/swagger` derives OpenAPI from class DTOs, and server validation must be authoritative anyway.

**Decision.** API: class-validator DTOs (+ Swagger CLI plugin). Web: Zod form schemas for fast feedback. Shared _types and constants_ live in `@salon/shared`, not shared validators.

**Consequences.** Some rule duplication (e.g. max lengths), mitigated by server-side errors being mapped onto form fields. Revisit if NestJS's Standard Schema support gains first-class Swagger integration.

## ADR-011: Response envelope and error codes

**Decision.** `{ data, meta? }` for success, `{ error: { code, message, details?, requestId, timestamp, path } }` for errors, via a global interceptor and filter. Stable machine-readable `code`s; human messages in English ([11](11-api-standards.md)).

**Consequences.** Clients get uniform handling, and the request id ties UI reports to logs.

## ADR-012: Next.js 16 with Cache Components and Partial Prefetching

**Decision.** Keep the scaffold defaults (`cacheComponents: true`, `partialPrefetching: true`). Shells prerender statically; user data loads client-side via TanStack Query.

**Consequences.** Non-deterministic values during render fail the build, which is a useful guard. Adopting server-side data fetching later requires `<Suspense>` boundaries and the token in a server-readable form (a BFF decision for Phase 1 if needed).

## ADR-013: No telemetry or hosted services added by scaffolds

**Context.** The NestJS 12 CLI wires `@nestjs/observe` (hosted telemetry) and `@nestjs/mau` (deployment) into new projects; Swagger UI pulls in `@scarf/scarf` (install analytics).

**Decision.** Removed `@nestjs/observe` and `@nestjs/mau`; `@scarf/scarf`'s install script is not allow-listed. Observability is chosen deliberately at deploy time ([17](17-deployment-strategy.md)).

**Consequences.** No data leaves the system without an explicit decision.

## ADR-014: The POS degrades gracefully offline; it does not sell offline

**Context.** G-9: power and network outages happen, and the till is the screen that must keep working. Real offline selling means a local database in the browser, numbers issued while disconnected and a sync that resolves conflicts, while the acceptance criteria demand gap-free numbers per branch and invoices that can't change once issued.

**Decision.** Degrade gracefully. Invoices are only issued by the server, in one transaction that takes the next number. The browser prices the cart with the same engine as the server (`priceInvoice` in `@salon/shared`) and sends the total it showed as `expectedTotal`, so a mismatch is a 409 `TOTAL_CHANGED`, never a silent different charge. Every money-moving POST carries an `Idempotency-Key` generated once per attempt, so retrying after a dropped connection returns the original invoice or payment instead of a second one. Receipts print from the browser. During an outage the salon writes a paper bill and enters the sale when the connection returns.

**Consequences.** One source of truth for numbers and totals; no sync or conflict code. A long outage stops card and invoice records until the network returns, which salons already handle with paper. Revisit with usage data: if outages are frequent, the next step is a queued checkout with server-assigned numbers on replay, not numbers issued offline.

## ADR-015: Receipts print from the browser; no server PDFs yet

**Context.** Phase 3 asked for "invoice PDF/print". Server-side PDFs need a rendering engine (headless browser or PDF library), fonts for Sinhala and Tamil, and storage or on-the-fly generation.

**Decision.** A print-only route (`/sales/invoices/[id]/receipt`, outside the app shell) renders the receipt from `GET /sales/invoices/:id/receipt` with print CSS that hides everything but the receipt and fills the paper's width, so it prints on receipt printers and A4 alike. Customers who want a file use the browser's "Save as PDF".

**Consequences.** No new infrastructure, and the receipt uses the same fonts and formatting as the app. Emailing or WhatsApp-ing an invoice (Phase 8) will need a server PDF; that is when the engine is chosen.

## ADR-016: Commissions are written in the sale's transaction

**Context.** Phase 4 must generate commissions when an invoice is paid and take them back on refund or void. Phase 3 emits `invoice.paid|voided|refunded` events, but only after commit and in process: there is no outbox until Phase 8. A listener that fails or a process that stops between the commit and the listener would leave a paid sale without its commission, and payroll would silently underpay. Commissions are money owed to staff, so they need the same guarantees as the sale.

**Decision.** `sales` defines a small port, `InvoiceSettlementParticipant` (`invoicePaid`, `invoiceVoided`, `invoiceCredited`), and `InvoicesService.registerSettlementParticipant`, like the customer-merge participants. `commissions` registers itself at start-up and is called with the sale's transaction client when an invoice becomes `PAID` (checkout or a later payment), when it is voided and when a credit note is issued. Commission and tip rows therefore commit or roll back with the sale; an idempotent replay never writes twice (and partial unique indexes back this up). Each person's ledger writes are serialised with `pg_advisory_xact_lock`, so month-to-date tiers are computed against a consistent ledger. The rule matching and maths are pure functions in `@salon/shared`.

Tips go into the same ledger as kind `TIP`, so payroll pays commission and tips out the same way, and a void takes both back.

**Consequences.** No lost or duplicated commissions, and no reconciliation job. A checkout does a little more work in its transaction (a rules query and one insert). `sales` still does not depend on `commissions`: the dependency arrow stays one way. When the outbox arrives (Phase 8), notifications and other non-financial reactions use it; money that must balance stays in-transaction.

## ADR-017: Payroll is monthly, business-wide and locked in order

**Context.** Salons in Sri Lanka pay monthly, statutory schemes (EPF/ETF) are reported per employer, and staff can work at several branches. A payroll that pays commissions must not pay the same entry twice, and a paid payroll must never change.

**Decision.** One run per calendar month for the whole business (`payroll_periods` unique by start date); creating or changing a run requires access to all branches. Runs are processed in order: a new run needs every earlier run locked and must start after the last one. A run is a draft (recalculated from the data, plus lines added by hand), approved by a holder of `payroll.approve` (only the Business Owner by default) after the figures are recomputed and found unchanged (409 `PAYROLL_CHANGED` otherwise), then locked once paid. Locking marks every unpaid commission, tip and adjustment earned up to the end of the month as paid out by that payslip, after checking the sums still match, and books advance recoveries. Entries earned or reversed later are picked up by the next run (a negative balance becomes a "Commission taken back" deduction). Statutory contributions are tenant rules (rate, who pays, whether commission counts), not code.

**Consequences.** Simple, auditable periods and no double payment; database triggers make approved runs read-only and locked runs final. Weekly or per-branch payrolls, attendance-based pay and statutory return files are not supported yet; they can be added as new period kinds and reports without changing the ledger.

## ADR-018: Checkout ports for packages, memberships and loyalty

**Context.** Phase 5 sells packages and memberships at the till, uses package sessions and loyalty points at checkout and applies membership discounts. All of it must commit or roll back with the sale: a session used on a sale that failed, or points spent on a payment that was never recorded, would break the acceptance rules (package balances equal purchases minus usages; points balance equals the ledger). Settlement participants ([ADR-016](#adr-016-commissions-are-written-in-the-sales-transaction)) only react after a sale is paid, voided or credited; Phase 5 also has to take part while the invoice is being built. `sales` must still not depend on the higher modules.

**Decision.** `sales` defines checkout ports in `sales.ports.ts` and a `SalesPorts` registry; `packages`, `memberships` and `loyalty` register their implementations at start-up, and also register as settlement and customer-merge participants.

- `PackageCheckoutPort`: quote a package for sale, create the client's package (`PENDING`) with its invoice line, check and lock the sessions a cart uses (all lines of one cart together), and record each use on its invoice line.
- `MembershipCheckoutPort`: quote a plan, create the client's membership (`PENDING`; a renewal of the same plan starts the day after the current one ends), and return the client's best current discount rate for the sale's business date.
- `LoyaltyPaymentPort`: spend points for a `LOYALTY_POINTS` payment (whole points, minimum balance, never below zero) and give them back when the payment is reversed.

`InvoicesService` resolves lines through the ports (a session line is a service line priced 0 that records who did the work; package and membership lines need a client), passes the member discount rate to the shared pricing engine (services only, after line discounts and before the invoice discount) and stores the membership on the invoice. Loyalty points are a payment method, not a discount, so totals, tax and reports are unchanged by how a sale is paid. The participants activate sold packages and memberships when the invoice is paid, earn points, and reverse sessions, points and sales on voids and credit notes. When a port is missing (a module not loaded) checkout answers 422 `NOT_AVAILABLE` for that kind of line.

**Consequences.** Sessions, points and sold items move in the sale's transaction, with the database ledgers and triggers as a second line of defence. `sales` depends only on its own interfaces. Commission rules see a session line as an ordinary service line priced 0: percent rules earn nothing on it and fixed rules earn their amount, so the business decides whether redemptions pay commission. The same pattern will carry the Phase 6 retail stock-out.

## ADR-019: Inventory at checkout

**Context.** Phase 6 sells retail products at the till and uses up products when services are done (recipes). The acceptance rule is that a branch's stock balance always equals the sum of its stock movements, and the business chooses whether stock may go negative. A sale that took stock but failed, or a void that did not give it back, would break the rule. `sales` must not depend on `inventory`.

**Decision.** `sales` adds an `InventoryCheckoutPort` to `SalesPorts` ([ADR-018](#adr-018-checkout-ports-for-packages-memberships-and-loyalty)): `quoteProducts` prices `PRODUCT` lines from the catalogue (active retail products only), and `stockOut` runs after the invoice lines are written, in the checkout transaction. `inventory` registers it at start-up, and also registers as a settlement participant.

- Stock leaves when the invoice is **issued**, not when it is paid: the goods leave the shop with the client. Retail lines are taken first (`SALE`), then what each service line's recipe uses times the services done (`CONSUMPTION`).
- The branch's balance rows are locked in product order before anything moves, so concurrent sales of the same products wait for each other instead of overselling or deadlocking.
- The negative stock policy applies to sales, adjustments and transfers (422 `INSUFFICIENT_STOCK`), and is checked again by the database trigger that sets `balance_after`. **Consumption is never refused**: a service in progress cannot be undone because a count was wrong; the balance goes negative and the next count or receipt corrects it.
- A void puts back every SALE and CONSUMPTION movement of the invoice not already returned (`SALE_RETURN` / `CONSUMPTION_RETURN`, each pointing at the movement it reverses). A refund puts back only the units the cashier says came back (`restockQuantity` on the credit note line; damaged or used goods are refunded without restocking), latest stock-outs first.
- Batch-tracked products are taken first expiry first; the ledger records which batch each movement used, so returns go back to the same batch.

When `inventory` is not loaded, `PRODUCT` lines answer 422 `NOT_AVAILABLE` and services sell without taking stock.

**Consequences.** Stock moves in the sale's transaction, with the ledger triggers (append-only movements, balance = Σ movements at commit, negative stock refused unless allowed) as a second line of defence. Checkout does a little more work: a recipe query, one balance lock and one movement per product used. `sales` depends only on its own interfaces; commission rules may target `PRODUCT` lines like any other.

## ADR-020: Reports read the ledgers live

**Context.** Phase 7 reports (profit and loss, sales, staff costs, stock value, expenses, client benefits) summarise the documents of Phases 3–6: invoices and their items, credit notes, payments, commissions, payroll runs, stock movements and expenses. The roadmap suggested summary tables or materialised views. Every tenant table is protected by row-level security ([ADR-002](#adr-002-shared-schema-multi-tenancy-with-postgresql-rls)); Postgres materialised views do not carry RLS, and refreshing summary tables needs a job runner, which arrives only in Phase 8. A salon writes hundreds, not millions, of documents a day.

**Decision.** Reports are plain `SELECT`s over the source tables, run in the caller's tenant transaction (so RLS applies), filtered by local business date and the caller's branches, with the arithmetic that turns sums into a statement in `@salon/shared` (`profitAndLoss`, `percentOf`, `staffTotalCost`), where the web app and the tests use the same code. Rules that keep the figures consistent with the documents:

- Sales count on the invoice's business date and leave voided invoices out; refunds count on the credit note's date; money collected counts on the payment's date (cash basis for "collected").
- Gift vouchers sold are a liability, not revenue; tips are passed to staff, not revenue and not a cost.
- Product cost is the stock movements' cost at the time (receipt cost), so cost of sales matches the stock ledger; consumables are the movements of services' recipes.
- Commissions count when earned; payroll counts once the run is approved or locked, by the run's end date, as gross pay minus the commissions and tips it carries (already counted), plus employer contributions. Draft runs are reported as a warning.
- A range is limited to 366 days; daily breakdowns up to 62 days, monthly beyond.

An index on `stock_movements (tenant_id, business_date)` was added for valuation and cost of sales.

**Consequences.** Figures are always current and reconcile with the documents by construction (the Phase 7 e2e suite checks it). If a report becomes slow for a large tenant, the fix is a per-tenant summary table maintained in the same transaction as the documents (as stock balances are) or refreshed by the Phase 8 worker, kept behind RLS; not a materialised view. Report queries are read-only and bounded by the range limit.

## ADR-021: File storage port

**Context.** Expenses need receipt photos and PDFs (BR-F1), the first files the product stores. Deployments differ: a single server with a disk in development and small installs, Supabase Storage in the hosted product. Files hold personal and financial data and must stay inside their tenant.

**Decision.** A `FileStorage` port (`put`, `get`, `remove`, `link`) with three drivers chosen by `STORAGE_DRIVER`: `local` (a directory, default), `supabase` (Storage REST API with the service-role key, private bucket, its own signed URLs) and `memory` (tests; refused in production).

- **Uploads go through the API**, never straight to storage: multipart, 5 MB limit, one file, and the type is decided by the file's **content** (magic bytes for JPEG, PNG, WebP, PDF), not its name or the browser's claim. The stored key is generated (`tenants/{tenantId}/expenses/{expenseId}/{uuid}.{ext}`); the user's file name is kept only as a label. The file is written before the row and removed if the row fails; removing a receipt deletes the file after the transaction commits.
- **Downloads use short-lived signed links** (default 5 minutes): the API checks access (`expenses.view` and branch access) and returns a link. For local and memory storage the link is `GET /files/:token`, a public route whose token is an HMAC-signed claim of key, name, type and expiry (`STORAGE_SIGNING_SECRET`, or a key derived from the JWT secret), served with `Content-Security-Policy: sandbox` and `nosniff`; Supabase links come from Supabase.
- The tenant data export reads files through the same port.

**Consequences.** No browser ever writes to the bucket and no unsigned path exposes a file. Swapping providers (S3, R2) is a new driver. Uploads cost API bandwidth, which is acceptable at 5 MB. Virus scanning is not done; the content check and the sandbox header limit what a hostile file can do.

## ADR-022: Job queue port, transactional outbox and cross-tenant job reads

**Context.** Phase 8 sends messages because something happened (a booking, a cancellation) or because time passed (a reminder 24 hours before, a package ending in a week, stock running low). A provider can be slow or down; a booking must never wait for it or fail because of it (acceptance: "a provider outage doesn't block bookings"). A message must go out once, and never without the client's consent, even when jobs are retried or run twice.

**Decision.**

- **Transactional outbox.** Modules publish events with `OutboxService.publish(tx, …)` in the same transaction as the change (`outbox_events`, tenant-scoped, RLS). Nothing is sent inside a request. A relay in the worker claims due events with `FOR UPDATE SKIP LOCKED` (several workers can relay), and queues **one job per subscriber** with a deterministic id (`outbox:<event>:<subscriber>`), so a relayed event is queued at most once per subscriber even if the relay runs twice. Failed relays back off; relayed events are pruned after a week.
- **A `JobQueue` port** with three drivers chosen by `JOB_QUEUE_DRIVER`: `bullmq` (Redis; production, required there), `local` (in-process, development) and `manual` (tests drain it with `JobsService.runUntilIdle()`). The worker is the same codebase (`node dist/worker.js`, `createApplicationContext` without HTTP); in development the API runs it in-process (`JOBS_IN_API`).
- **Schedules** (`every()`): tenant sweeps (reminders every 5 minutes, expiry notices and low-stock alerts every 6 hours) fan out one job per active business with an id per time bucket; platform tasks (outbox pruning, recovery of lost sends, due campaigns) run once per tick. BullMQ job schedulers make each schedule run once across workers.
- **Idempotency is in the data, not the queue.** Every planned message has a `dedupe_key` unique per business (`appointment.reminder:<appointment>:<startsAt>`, `campaign:<campaign>:<client>`); planning it again returns the first. Sends are claimed with a conditional update (PENDING → SENDING); a send job for a message that is no longer PENDING does nothing.
- **At most once when the outcome is unknown.** Our own retries (5 attempts, 1, 2, 4, 8 minutes) apply only when the provider _refused_ with a retryable error. A message stuck in SENDING (the worker died mid-call) becomes FAILED with "outcome unknown", never resent automatically: a duplicate reminder is worse than a missing one, and staff can resend from the log.
- **Consent is checked three times**: when the message is planned (else it is recorded as SKIPPED with the reason), again just before sending, and by a database trigger that refuses SENDING without consent on that channel for that purpose (appointment messages and marketing are separate consents).
- **Cross-tenant reads in `*.cross-tenant.ts` only.** The worker must find work across businesses (due outbox events, stale messages, due campaigns, a webhook's message by provider id). Those reads use the system connection in files named `*.cross-tenant.ts` (the ESLint rule allows exactly these), with column-level grants to `salon_system` (ids, tenant, status, schedule, provider ids; never message bodies). Each item is then handled inside its business with `PrismaService.withTenant()`.
- **Background jobs have no request principal**, so they read through read models (`MessageContextReader`, like ADR-020) and pass `tenantId` explicitly.

**Consequences.** Bookings never touch a provider; an outage only delays messages (they wait in PENDING and retry). Production needs Redis and at least one worker process. Tests are deterministic (manual queue). Exactly-once delivery is not promised: the rare unknown outcome is surfaced as FAILED instead of risking a duplicate. Adding an event-driven feature is a subscriber, and a timed one is a sweep.

## ADR-023: Public booking runs as a service principal; deposits behind a payment gateway port

**Context.** Phase 9 lets clients book from a public page, without an account, and pay a deposit online. Everything a booking needs (branches, the catalogue, rosters, availability, the overlap guarantee, the outbox) is written for a signed-in member inside one business, under row-level security. A payment provider confirms payment server to server, naming only an order id, outside any business. Deposits are money: they must never be confirmed by the browser, used twice or refunded beyond what was paid.

**Decision.**

- **A service principal, not a bypass.** Public requests and payment notices resolve the business first (by slug, or by deposit id through `OnlineBookingCrossTenant`, a `*.cross-tenant.ts` file with column grants to `salon_system`: tenant id and status only), then run as `RequestContext.servicePrincipal('online-booking')`: confined to that business (RLS applies through `withTenant`), all branches, **no permissions**, a nil user id. History and the audit log record "Online booking" with no user. The existing services (appointments, availability, customers) are reused unchanged; nothing public reaches a staff endpoint.
- **A business that does not take bookings answers 404 like an unknown one.** The public API is rate-limited per address; bookings and cancellations more strictly. A honeypot field, a cap of 3 upcoming online bookings per mobile number and the booking window are the anti-abuse rules; a CAPTCHA can be added later behind the same endpoint.
- **The slot is searched again in the booking transaction**, and the exclusion constraint from Phase 2 settles two clients taking one time (409 `SLOT_TAKEN`).
- **`PaymentGateway` port** (`checkout()` → a hosted checkout the browser is sent to; `verifyNotice()` → a verified outcome or nothing). Drivers: **PayHere** (MD5 checkout hash and `md5sig` notice signature with the merchant secret), **test** (a pretend checkout page in the web app, HMAC-signed outcomes; refused in production), **none** (deposits can't be turned on). Card details never touch our pages.
- **Only the signed notice confirms.** A booking with a deposit is `PENDING_PAYMENT` and holds its time until `hold_expires_at`; its `appointment.booked` event is written only when the notice arrives (amount and currency checked), so the client is not confirmed before paying. A sweep releases unpaid holds and cancels the appointment without a message (it was never confirmed) and publishes `online-booking.expired`. A payment arriving after release is kept as the client's credit and the desk is told.
- **Deposits are a ledger, checked by the database.** At the till a deposit is a payment method (`ONLINE_DEPOSIT`, through `SalesPorts` like ADR-018), naming the deposit; reversals on void name it too. A deferred constraint trigger keeps applied ≥ 0, applied + refunded ≤ amount and nothing applied from an unpaid deposit; state triggers keep the amount and provider fixed and allow only forward transitions. Refunds through the provider are recorded by staff (only the unused part).
- **The client's link is an HMAC-signed token** (business and booking ids; `BOOKING_LINK_SECRET`, else derived from the JWT secret), sent in a request body, not stored.

**Consequences.** Online booking needs no new permission model and cannot read another business. Adding a provider (Stripe, a bank gateway) is a driver. A provider outage only delays confirmation; the hold expires and frees the time. Deposits are not yet refunded through the provider's API.
