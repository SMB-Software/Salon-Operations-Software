# 03 — System Architecture

## Context

```mermaid
flowchart LR
    subgraph Users
      O[Owner / Manager]
      R[Receptionist]
      S[Stylist]
      P[Platform staff]
    end
    subgraph Platform
      W["Web app<br/>Next.js (apps/web)"]
      A["API<br/>NestJS modular monolith (apps/api)"]
      DB[("PostgreSQL 17<br/>Supabase")]
      ST[("Supabase Storage<br/>private buckets (later)")]
    end
    subgraph "External (Phase 8)"
      SMS[SMS gateway]
      WA[WhatsApp Business API]
      EM[Email provider]
    end
    O & R & S & P -->|HTTPS| W
    W -->|"REST /api/v1 (JSON, bearer token)"| A
    A -->|"salon_app role, RLS"| DB
    A -->|signed URLs| ST
    A -.-> SMS & WA & EM
```

Key properties:

- **The browser talks only to the API.** It never connects to the database, Supabase Data API or Storage directly. Files are uploaded and downloaded through short-lived signed URLs that the API issues after checking permissions (ADR-004).
- **One API deployable** containing all modules (ADR-001). It scales horizontally because it's stateless: sessions live in the database, and there is no in-process state that must survive between requests.
- **One database** with tenant isolation enforced by row-level security (ADR-002, [05-multi-tenancy-design.md](05-multi-tenancy-design.md)).

## Monorepo layout

```
.
├── apps/
│   ├── api/                  NestJS 12 API (ESM) + Prisma 7
│   └── web/                  Next.js 16 App Router
├── packages/
│   ├── shared/               @salon/shared — contracts used by both apps (built to dist/)
│   └── config/               @salon/config — tsconfig bases, ESLint presets
├── docs/                     architecture & standards (this folder)
├── infrastructure/docker/    Postgres init script for local development
├── scripts/db/               one-off SQL for hosted environments
├── .github/workflows/        CI
├── docker-compose.yml        local PostgreSQL 17
├── package.json              root scripts (pnpm -r …)
└── pnpm-workspace.yaml
```

Dependency direction: `apps/* → packages/shared → (nothing)`, and `apps/* → packages/config` for tooling. The apps never import from each other. `packages/shared` contains **types and constants only**: no framework code and no business logic that one side could bypass. Validation rules that must be authoritative live in the API.

## Request lifecycle (authenticated, Phase 1+)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (web)
    participant A as API
    participant G as Guards
    participant S as Service
    participant D as PostgreSQL
    B->>A: PATCH /api/v1/branches/:id (Bearer token)
    A->>A: RequestContextMiddleware (request id, ALS)
    A->>G: ThrottlerGuard → JwtAuthGuard → PermissionsGuard
    G-->>A: principal {userId, tenantId, branches, permissions}
    A->>A: ValidationPipe (DTO)
    A->>S: controller → service.update(id, dto)
    S->>D: BEGIN; set_config('app.tenant_id', tid, true)
    S->>D: UPDATE branches … (RLS: tenant_id = tid)
    S->>D: INSERT audit_logs …; COMMIT
    S-->>A: BranchDto
    A-->>B: 200 { data } + x-request-id
```

## Module map

See [10-backend-architecture.md](10-backend-architecture.md) for the full table of modules, their tables and allowed dependencies. In summary:

```mermaid
flowchart TB
    subgraph Platform core [Phase 1]
      auth --> users
      auth --> tenants
      users --> access[access-control]
      tenants --> access
      tenants --> branches
      audit
    end
    subgraph Operations [Phase 2]
      appointments --> customers
      appointments --> employees
      appointments --> services
      employees --> branches
    end
    subgraph Revenue [Phases 3–5]
      sales --> appointments
      sales --> packages
      commissions --> sales
      payroll --> commissions
    end
    subgraph Stock [Phase 6]
      inventory --> suppliers
    end
    sales -. "stock-out port" .-> inventory
    reports -. "read models" .-> sales & appointments & inventory
    notifications -. "domain events" .-> appointments & sales
```

## Architectural risks and mitigations

| #   | Risk                                                           | Impact                    | Mitigation                                                                                                   |
| --- | -------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| R1  | Cross-tenant data leak through a missed filter                 | Critical: trust and legal | RLS + restricted DB role + boot-time role check + composite FKs + isolation e2e test in CI                   |
| R2  | System context (BYPASSRLS) is misused for convenience          | Critical                  | Separate `SystemPrismaService`, import restricted by lint rule to auth/tenants/platform, every use audited   |
| R3  | Module boundaries erode in a monolith ("just inject Prisma")   | High: big ball of mud     | Ownership table, lint import rules per module (Phase 1), code review checklist                               |
| R4  | Double-booking under concurrency                               | High                      | PostgreSQL exclusion constraint on employee/resource time ranges (Phase 2), not just application checks      |
| R5  | Invoice numbering gaps or duplicates under load                | High: tax compliance      | `document_sequences` with row locks in the same transaction                                                  |
| R6  | Money rounding errors                                          | High                      | `NUMERIC` in DB, `Decimal` in API, strings in JSON, a single rounding policy per tenant                      |
| R7  | Timezone bugs in "today" and reports                           | Medium                    | Store UTC; compute day boundaries in branch timezone; tests with Asia/Colombo (UTC+05:30, a non-hour offset) |
| R8  | Poor connectivity at branches                                  | Medium                    | Small payloads, retries, idempotency keys for payments; offline POS decision (G-9) before Phase 3            |
| R9  | Connection exhaustion on Supabase                              | Medium                    | Transaction pooler, modest `DATABASE_POOL_MAX`, transaction-local settings                                   |
| R10 | Framework churn (Next 16, Nest 12, Prisma 7 are recent majors) | Medium                    | Pinned lockfile, `minimumReleaseAge`, CI on every PR, upgrade one major at a time                            |
| R11 | PDPA (Sri Lanka) non-compliance                                | High                      | Consent fields, data export and erasure workflows, audit log, data minimisation in logs                      |
| R12 | Vendor lock-in to Supabase                                     | Low–Medium                | Only standard Postgres features used; no Supabase Auth or Data API; Storage behind an API port               |

## Scalability path

1. **Now**: one API instance and Supabase Postgres. Enough for hundreds of salons.
2. **Scale out**: multiple stateless API instances behind a load balancer (`TRUST_PROXY=true`), with a bigger Supabase compute tier.
3. **Read load**: reporting queries go to summary tables or materialised views, refreshed by jobs (Phase 7), and later to a read replica.
4. **Background work**: BullMQ workers run the same codebase in a worker process (Phase 8). Still a monolith: one codebase, two process types.
5. **Large tenants**: move a tenant to a dedicated database. The schema is identical and the connection is chosen per tenant.
