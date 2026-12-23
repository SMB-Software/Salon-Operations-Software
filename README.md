# Salon Operations Software

Multi-tenant SaaS for beauty salons, spas, bridal and nail studios: appointments, clients, staff, POS, commissions, packages, inventory and reporting. Each business (tenant) gets isolated data, its own branches, roles and settings. The first market is Sri Lanka (LKR, Asia/Colombo, English/Sinhala/Tamil), all configurable per tenant.

> **Status: Phase 9 (advanced features) in progress: online booking is done.** Clients book from the business's public page (`/book/<slug>`): they choose a branch, services offered online, a stylist if the business allows it and a free time, and get a private link to view or cancel within the business's cut-off. The page is rate-limited and runs inside the business with row-level security; the database still settles two clients racing for one time. A business can ask for a deposit (fixed or a percentage), paid through PayHere's hosted checkout: the time is held until the signed payment notice arrives and released if it doesn't, and the deposit is used at the till as a payment or refunded. A waitlist, filled at the desk or from the public page, tells the first waiting clients by message when a suitable time opens. Phase 8 added automation: booking confirmations, change and cancellation notices, reminders and package or membership expiry notices go out automatically by WhatsApp, SMS or email in the client's language, only on channels the client agreed to (appointment messages and marketing are separate consents, and the database refuses to send without consent). Messages are written to a transactional outbox with the booking and sent by a worker with retries, so a provider outage never blocks a booking and a retry never sends twice. Businesses edit the wording per language with a live preview, see every message and its delivery status, and send campaigns to segments of clients (visits, spend, birthdays, membership) with STOP replies and unsubscribe links honoured at once. Staff get an in-app inbox for low stock, sent campaigns and failing messages. Phase 7 added expenses with receipt photos and PDFs (checked by content, opened through short-lived signed links) and categories; reports for sales (by service, staff, branch and payment method), profit and loss, staff costs, expenses, stock value on any date and client benefits, each limited to the branches a member can access, by local business date, with CSV and Excel export that is permission-checked and audited; a dashboard with this month's sales against last month, profit to date and stock; and the owner's full data export as a ZIP. Reports read the ledgers live and are tested to reconcile with the source documents. Phase 6 added products, suppliers and purchase orders with partial receiving; batches with expiry (first-expiry-first-out); stock taken out by retail sales at the till and by service recipes, put back on voids and chosen refunds; adjustments and counts with reasons, transfers between branches and low-stock alerts. Every change is an append-only stock movement, and the database keeps each balance equal to the sum of its movements; negative stock is a per-business setting. Phase 5 added prepaid service packages, sold at the till and used at checkout (the stylist is still recorded), with balances that always equal purchases minus usages (enforced by the database); memberships give their discount on services through the shared pricing engine; loyalty points are earned on paid sales and spent as a payment method, with the balance kept as an append-only ledger. Voids and refunds give back or take back sessions, points and what was sold. Phase 4 added commission rules, commissions and tips earned on payment, and monthly payroll runs that are approved by the owner and locked. On top of Phases 1–3: the platform (sign-in, onboarding, branches, team and roles, audit log, tenant isolation by row-level security); clients, staff, services and the front-desk calendar with a database-enforced guarantee against double booking; and a tablet-first point of sale with gap-free invoice numbers, immutable invoices, refunds, gift vouchers, a cash drawer and a daily sales report. See the [roadmap](docs/15-development-roadmap.md).

## Stack

|         |                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------- |
| Web     | Next.js 16 · React 19 · Tailwind CSS 4 · shadcn/ui · TanStack Query · React Hook Form + Zod · Zustand         |
| API     | NestJS 12 (ESM, modular monolith) · REST `/api/v1` · Swagger · class-validator                                |
| Data    | PostgreSQL 17 (Supabase) · Prisma 7 · row-level security for tenant isolation                                 |
| Tooling | pnpm workspaces · TypeScript 6 · ESLint 10 · Prettier · Vitest · Playwright · Docker Compose · GitHub Actions |

Why each piece: [docs/04-technology-stack.md](docs/04-technology-stack.md). Key decisions: [docs/20-architecture-decisions.md](docs/20-architecture-decisions.md).

## Repository layout

```
apps/api          NestJS API + Prisma schema & migrations
apps/web          Next.js web app
packages/shared   contracts shared by both apps (permission keys, API envelope types)
packages/config   shared tsconfig + ESLint presets
docs/             architecture, standards, roadmap (start with 01-project-overview.md)
infrastructure/   local Postgres init script
scripts/db/       one-off SQL for hosted environments
```

## Getting started

### Prerequisites

- Node.js **22** (`.nvmrc`), pnpm **10** (`corepack enable`)
- Docker Desktop, for the local database (or any PostgreSQL 17; see below)

### 1. Install

```bash
pnpm install            # also generates the Prisma client
```

### 2. Configure

```bash
cp .env.example .env                       # docker compose (database passwords)
cp apps/api/.env.example apps/api/.env     # API
cp apps/web/.env.example apps/web/.env.local
```

The defaults work with the Docker database as-is.

### 3. Database

```bash
pnpm docker:up          # PostgreSQL 17 on :5432; first start creates the salon_app role and salon_test DB
pnpm db:deploy          # apply migrations (tables, RLS policies, grants)
pnpm db:seed            # permission catalog
pnpm db:seed:demo       # optional: a demo business to click around in (--reset to recreate it)
```

The demo seed creates **Lotus Hair & Beauty**: two branches, a catalogue, six staff with rosters, 40 clients and about 1,900 appointments from two months ago to ten days ahead, all relative to today. On top of that it runs the business: every completed appointment is checked out (about 1,500 invoices with cash drawers, tips, discounts, gift vouchers, packages, memberships, loyalty points and online deposits), with stock, suppliers and purchase orders, commissions and locked payroll runs for the previous months, expenses, online bookings and the waitlist, client messages and campaigns. It takes about a minute. Sign in as `owner@`, `manager.kandy@`, `reception@`, `kumari@` or `accounts@lotus.demo.test` with the password `Lotus-Demo-2026` (or set `DEMO_PASSWORD` before seeding). It only touches the `demo-lotus` business and refuses to run when `NODE_ENV=production`.

The API connects as **`salon_app`**, a role that can't bypass row-level security. Sign-in, onboarding and platform administration, which must look across tenants, use **`salon_system`** (`DATABASE_SYSTEM_URL`). Migrations run as `postgres`. See [docs/05-multi-tenancy-design.md](docs/05-multi-tenancy-design.md).

<details>
<summary>Using Supabase instead of Docker</summary>

1. Create a Supabase project. Disable the Data API (the app never uses it).
2. In `apps/api/.env` set `MIGRATION_DATABASE_URL` to the **direct** (or session pooler) connection string as `postgres`.
3. `pnpm db:deploy`, then run `scripts/db/enable-app-role-login.sql` and `scripts/db/enable-system-role-login.sql` in the Supabase SQL editor, each with its own generated password.
4. Set `DATABASE_URL` to the **transaction pooler** string with user `salon_app.<project-ref>` and its password, and `DATABASE_SYSTEM_URL` to the same string with user `salon_system.<project-ref>` and its password.
5. `pnpm db:seed`.

Never run `db:migrate` (`prisma migrate dev`) against a hosted database.
</details>

### 4. Run

```bash
pnpm dev                # shared (watch) + API on :4000 + web on :3000
```

| URL                                       |                      |
| ----------------------------------------- | -------------------- |
| http://localhost:3000                     | Web app              |
| http://localhost:4000/api/v1/health       | Liveness             |
| http://localhost:4000/api/v1/health/ready | Readiness (database) |
| http://localhost:4000/api/docs            | Swagger UI           |

### 5. First sign-in

Client messages (Phase 8) print to the API log by default (`SMS_DRIVER=console`, `WHATSAPP_DRIVER=console`), and the jobs that send them run inside the API (`JOB_QUEUE_DRIVER=local`). To run them as in production, start Redis (`docker compose --profile jobs up -d`), set `JOB_QUEUE_DRIVER=bullmq` and `REDIS_URL=redis://localhost:6379` in `apps/api/.env`, and run the worker next to the API (`pnpm --filter @salon/api build && pnpm --filter @salon/api worker`).

Online booking (Phase 9) is switched on per business under Settings → Online booking, which shows the public link (`http://localhost:3000/book/<your-slug>`). Development uses a pretend payment provider (`PAYMENT_GATEWAY_DRIVER=test`): when a deposit is due, the booking page opens `/pay/test`, where you choose whether the payment succeeds or fails (leave the page to let the hold run out). To try PayHere's sandbox, set `PAYMENT_GATEWAY_DRIVER=payhere` and the `PAYHERE_*` values in `apps/api/.env`; PayHere must be able to reach `API_PUBLIC_URL`.

Open http://localhost:3000/sign-up and enter an email address. With the default `MAIL_TRANSPORT=console` the sign-up link is printed in the API log. To see real emails, run Mailpit (`docker compose --profile mail up -d`), set `MAIL_TRANSPORT=smtp` in `apps/api/.env` (its comments give the rest) and open http://localhost:8025.

Follow the link, choose a password, and the onboarding wizard creates your business and first branch. To open the platform area (`/platform/tenants`), grant yourself a platform role:

```bash
pnpm --filter @salon/api platform:grant you@example.com SUPER_ADMIN
```

## Scripts (root)

| Script                                                                                    | Does                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `dev:api` / `dev:web`                                                        | Run apps in watch mode                                                                                                                                                 |
| `pnpm build`                                                                              | Build every package                                                                                                                                                    |
| `pnpm lint` · `pnpm typecheck` · `pnpm test`                                              | Quality gates (all packages)                                                                                                                                           |
| `pnpm test:e2e`                                                                           | API e2e. Set `TEST_DATABASE_URL`, `TEST_SYSTEM_DATABASE_URL` and `TEST_MIGRATION_DATABASE_URL` to include the database suites ([docs/16](docs/16-testing-strategy.md)) |
| `pnpm format` / `format:check`                                                            | Prettier                                                                                                                                                               |
| `pnpm check`                                                                              | format check + lint + typecheck + tests                                                                                                                                |
| `pnpm db:generate` · `db:validate` · `db:migrate` · `db:deploy` · `db:seed` · `db:studio` | Prisma                                                                                                                                                                 |
| `pnpm docker:up` / `docker:down`                                                          | Local PostgreSQL (add `--profile mail` to `docker compose` for Mailpit, `--profile jobs` for Redis)                                                                    |

Browser tests: `pnpm --filter @salon/web exec playwright install chromium` once, then `pnpm --filter @salon/web test:e2e`. The Phase 1 journey, the Phase 2 booking flow and the Phase 3 POS checkout also need the API (with `MAIL_TRANSPORT=smtp`, `SMTP_HOST=localhost`, `SMTP_PORT=1025`) and Mailpit running; enable them with `E2E_JOURNEY=1`.

## Documentation

All design documentation lives in [`docs/`](docs/01-project-overview.md): requirements, architecture, multi-tenancy, database, auth, API standards, design system, security, localization, roadmap, testing, deployment, coding standards, module guidelines and ADRs.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
