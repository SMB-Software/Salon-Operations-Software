# 04 — Technology Stack

Versions are the ones resolved in `pnpm-lock.yaml` at the end of Phase 0 (December 2026). The lockfile is the source of truth; this table explains _why_ each piece is here.

## Runtime and tooling

| Concern         | Choice                          | Version                         | Notes                                                                                                                                                                                                               |
| --------------- | ------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime         | Node.js                         | 22 LTS (`.nvmrc`)               | `engines.node >= 22.12` (native `process.loadEnvFile`, stable ESM/`require(esm)`).                                                                                                                                  |
| Package manager | pnpm workspaces                 | 10.x                            | Strict, fast, disk-efficient. `minimumReleaseAge: 1440` refuses versions younger than 24 h (supply-chain safeguard).                                                                                                |
| Language        | TypeScript                      | ~6.0                            | Pinned to 6.0.x across the workspace. TypeScript 7 (native Go compiler) is released but `typescript-eslint` supports `<6.1` and NestJS decorator metadata tooling has not been validated on it. Revisit in Phase 2. |
| Lint            | ESLint 10 + typescript-eslint 8 | flat config                     | Shared presets in `packages/config/eslint`. The NestJS 12 scaffold ships oxlint; replaced with ESLint for one linter across the repo.                                                                               |
| Format          | Prettier 3                      | + `prettier-plugin-tailwindcss` | Root `.prettierrc.json`.                                                                                                                                                                                            |
| Containers      | Docker Compose                  | v2 spec                         | Local PostgreSQL only. Apps run on the host for fast reloads.                                                                                                                                                       |
| CI              | GitHub Actions                  | —                               | `.github/workflows/ci.yml`.                                                                                                                                                                                         |

## Backend (`apps/api`)

| Concern          | Choice                                                              | Why                                                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework        | **NestJS 12** (ESM)                                                 | Modules + DI map directly onto the modular-monolith design. v12 is ESM-only: relative imports end in `.js`.                                                                                                                   |
| HTTP adapter     | Express 5 (`@nestjs/platform-express`)                              | Widest middleware ecosystem (helmet, multer later). Swappable.                                                                                                                                                                |
| Config           | `@nestjs/config` + **Zod** schema                                   | Env validated once at boot; app refuses to start with bad config.                                                                                                                                                             |
| Validation       | `class-validator` + `class-transformer` via global `ValidationPipe` | First-class integration with `@nestjs/swagger`, so DTOs drive both validation and OpenAPI docs.                                                                                                                               |
| API docs         | `@nestjs/swagger` (OpenAPI 3)                                       | Served at `/api/docs` (UI) and `/api/docs-json`.                                                                                                                                                                              |
| Health           | `@nestjs/terminus`                                                  | Liveness and readiness (DB ping) probes.                                                                                                                                                                                      |
| Rate limiting    | `@nestjs/throttler`                                                 | Global default; stricter limits on auth routes in Phase 1.                                                                                                                                                                    |
| Security headers | `helmet`                                                            |                                                                                                                                                                                                                               |
| Logging          | NestJS `ConsoleLogger` in JSON mode                                 | Structured JSON lines in production, pretty in development. No extra dependency. Request id correlation via `x-request-id`.                                                                                                   |
| ORM              | **Prisma 7.10** with `@prisma/adapter-pg`                           | Type-safe client, declarative schema, migration history. Prisma 7 uses driver adapters (node-postgres) and `prisma.config.ts`. The npm `latest` tag currently points to an 8.0 release candidate; we pin the last stable 7.x. |
| Tests            | **Vitest 4** + Supertest                                            | NestJS 12 scaffolds Vitest; fast, ESM-native.                                                                                                                                                                                 |

## Database

| Concern  | Choice                                       | Why                                                                                                                             |
| -------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Engine   | **PostgreSQL 17**                            | RLS, partial indexes, `NUMERIC`, `timestamptz`, JSONB, exclusion constraints (for double-booking prevention in Phase 2).        |
| Provider | **Supabase** (managed Postgres)              | Managed backups, pooling (Supavisor), storage. Used as a database — the Supabase Data API is **not** used by the app (ADR-004). |
| Local    | Docker `postgres:17-alpine`, or `prisma dev` | Same major version as Supabase.                                                                                                 |
| Files    | Supabase Storage (from Phase 2/7)            | Private buckets, signed URLs issued by the API only.                                                                            |

## Frontend (`apps/web`)

| Concern              | Choice                                        | Why                                                        |
| -------------------- | --------------------------------------------- | ---------------------------------------------------------- |
| Framework            | **Next.js 16** (App Router, Turbopack)        | Routing, layouts, streaming, image/font optimisation.      |
| UI runtime           | React 19                                      |                                                            |
| Styling              | **Tailwind CSS 4**                            | Design tokens as CSS variables in `globals.css`.           |
| Components           | **shadcn/ui** (Radix primitives)              | Owned source in `src/components/ui`, themed to our tokens. |
| Forms                | React Hook Form + Zod (`@hookform/resolvers`) |                                                            |
| Server state         | TanStack Query 5                              | Caching, retries, pagination for API data.                 |
| Client state         | Zustand 5                                     | Only for true client state (session, UI prefs).            |
| Icons                | Lucide React                                  |                                                            |
| Toasts               | Sonner (via shadcn)                           |                                                            |
| Unit/component tests | Vitest + Testing Library + jsdom              |                                                            |
| E2E tests            | Playwright                                    |                                                            |

## Shared packages

| Package         | Contents                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `@salon/shared` | Permission catalog, role keys, API envelope and error types, pagination constants. No framework code; compiled to ESM with declarations. |
| `@salon/config` | `tsconfig` bases and ESLint presets.                                                                                                     |

## Deliberately not used (yet)

| Not used                       | Reason                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Supabase Auth                  | Auth is owned by the API (ADR-003).                                                                                   |
| Supabase client in the browser | Would bypass API business rules (ADR-004).                                                                            |
| Turborepo / Nx                 | pnpm recursive scripts are enough for two apps; add Turborepo when build caching matters.                             |
| Redis / queues                 | Not needed until notifications (Phase 8). `@nestjs/bullmq` is the planned choice.                                     |
| GraphQL                        | REST fits the CRUD-heavy domain and is simpler to secure and cache.                                                   |
| i18n library                   | `next-intl` is planned for Phase 1 when the first translated screens ship ([14-localization.md](14-localization.md)). |
| Microservices                  | ADR-001.                                                                                                              |
