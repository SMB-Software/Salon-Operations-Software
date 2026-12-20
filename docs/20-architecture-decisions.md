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
