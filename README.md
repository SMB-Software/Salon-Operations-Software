# Salon Operations Software

Multi-tenant SaaS for beauty salons, spas, bridal and nail studios: appointments, clients, staff, POS, commissions, packages, inventory and reporting. Each business (tenant) gets isolated data, its own branches, roles and settings. The first market is Sri Lanka (LKR, Asia/Colombo, English/Sinhala/Tamil), all configurable per tenant.

> **Status: Phase 0 (foundation) complete.** Architecture, documentation, monorepo, API and web foundations, and the platform-core database schema with row-level security. Business modules start in Phase 1. See the [roadmap](docs/15-development-roadmap.md).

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
```

The API connects as **`salon_app`**, a role that can't bypass row-level security. Migrations run as `postgres`. See [docs/05-multi-tenancy-design.md](docs/05-multi-tenancy-design.md).

<details>
<summary>Using Supabase instead of Docker</summary>

1. Create a Supabase project. Disable the Data API (the app never uses it).
2. In `apps/api/.env` set `MIGRATION_DATABASE_URL` to the **direct** (or session pooler) connection string as `postgres`.
3. `pnpm db:deploy`, then run `scripts/db/enable-app-role-login.sql` in the Supabase SQL editor with a generated password.
4. Set `DATABASE_URL` to the **transaction pooler** string with user `salon_app.<project-ref>` and that password.
5. `pnpm db:seed`.

Never run `db:migrate` (`prisma migrate dev`) against a hosted database.
</details>

### 4. Run

```bash
pnpm dev                # shared (watch) + API on :4000 + web on :3000
```

| URL                                       |                                     |
| ----------------------------------------- | ----------------------------------- |
| http://localhost:3000                     | Web app (dashboard shell, login UI) |
| http://localhost:4000/api/v1/health       | Liveness                            |
| http://localhost:4000/api/v1/health/ready | Readiness (database)                |
| http://localhost:4000/api/docs            | Swagger UI                          |

## Scripts (root)

| Script                                                                                    | Does                                                                                                                                                            |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `dev:api` / `dev:web`                                                        | Run apps in watch mode                                                                                                                                          |
| `pnpm build`                                                                              | Build every package                                                                                                                                             |
| `pnpm lint` · `pnpm typecheck` · `pnpm test`                                              | Quality gates (all packages)                                                                                                                                    |
| `pnpm test:e2e`                                                                           | API e2e. Set `TEST_DATABASE_URL` and `TEST_MIGRATION_DATABASE_URL` to include the database and tenant-isolation suites ([docs/16](docs/16-testing-strategy.md)) |
| `pnpm format` / `format:check`                                                            | Prettier                                                                                                                                                        |
| `pnpm check`                                                                              | format check + lint + typecheck + tests                                                                                                                         |
| `pnpm db:generate` · `db:validate` · `db:migrate` · `db:deploy` · `db:seed` · `db:studio` | Prisma                                                                                                                                                          |
| `pnpm docker:up` / `docker:down`                                                          | Local PostgreSQL                                                                                                                                                |

Browser tests: `pnpm --filter @salon/web exec playwright install chromium` once, then `pnpm --filter @salon/web test:e2e`.

## Documentation

All design documentation lives in [`docs/`](docs/01-project-overview.md): requirements, architecture, multi-tenancy, database, auth, API standards, design system, security, localization, roadmap, testing, deployment, coding standards, module guidelines and ADRs.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
