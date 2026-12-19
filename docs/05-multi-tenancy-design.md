# 05 — Multi-Tenancy Design

## Decision

**Shared database, shared schema, `tenant_id` on every tenant-owned row, enforced by PostgreSQL row-level security (RLS).** See ADR-002 in [20-architecture-decisions.md](20-architecture-decisions.md).

```
Platform
 └── Tenant (business)                 tenants
      ├── Branches                     branches.tenant_id
      ├── Memberships (users ↔ tenant) tenant_memberships.tenant_id
      │    ├── Roles assigned          user_roles.tenant_id
      │    └── Branch access           membership_branches.tenant_id
      ├── Roles → permissions          roles.tenant_id, role_permissions.tenant_id
      └── (later) customers, employees, services, appointments, invoices, stock… all with tenant_id
```

### Alternatives considered

| Model                               | Isolation                           | Cost / ops                                                                           | Verdict                                                        |
| ----------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Database per tenant                 | Strongest                           | One DB per salon: unaffordable at SME price points, migrations × N                   | Rejected                                                       |
| Schema per tenant                   | Strong                              | Thousands of schemas, slow migrations, connection-pool churn, Prisma support awkward | Rejected                                                       |
| **Shared schema + tenant_id + RLS** | Strong when RLS is enforced         | One schema, one migration path, cheap                                                | **Chosen**                                                     |
| Shared schema, app filtering only   | Weak: one missed `where` leaks data | Cheapest                                                                             | Rejected: the brief rightly says filtering alone is not enough |

A future enterprise tier can still get a dedicated database. The code is the same; only the connection string differs.

## Three layers of enforcement

Each layer assumes the one above it can fail.

### Layer 1: authenticated tenant context (API)

- The active tenant comes **only** from the verified access token. In Phase 1 the token's `tid` claim is set at sign-in or tenant switch, after the API checks that the user has an `ACTIVE` membership in that tenant.
- It is **never** taken from a header, query string or request body. The global `ValidationPipe` rejects unknown body properties (`forbidNonWhitelisted`), so a smuggled `tenantId` fails with 400.
- The auth guard stores the principal (`userId`, `tenantId`, branch access, permissions) in `RequestContext`, a per-request `AsyncLocalStorage` store in [request-context.ts](../apps/api/src/common/context/request-context.ts).
- `RequestContext.requireTenantId()` throws 403 when there is no tenant, so tenant-scoped code fails closed.

### Layer 2: scoped data access (API)

- Tenant-owned data is accessed only through `PrismaService.withTenant(tenantId, tx => …)` or `withCurrentTenant(tx => …)` ([prisma.service.ts](../apps/api/src/database/prisma.service.ts)).
- These open a transaction and run `set_config('app.tenant_id', $1, true)`. The setting is **transaction-local**: it can't leak to the next request on the same pooled connection, and it works with poolers in transaction mode (Supabase Supavisor on port 6543).
- Services still write `where: { tenantId }` and set `tenantId` on create. That keeps queries index-friendly and intent explicit. RLS is the safety net, not the primary filter.

### Layer 3: row-level security (PostgreSQL)

Defined in the initial migration ([migration.sql](../apps/api/prisma/migrations/20261219000000_init_platform_core/migration.sql)):

- The API connects as **`salon_app`**: `NOSUPERUSER NOBYPASSRLS`, not the owner of any table, and granted only the privileges each table needs.
- RLS is **enabled on every table**. A role without a policy sees nothing. That includes Supabase's `anon` and `authenticated` roles, whose grants are also revoked.
- Policy on each tenant-owned table:

  ```sql
  CREATE POLICY tenant_isolation ON branches TO salon_app
    USING      (tenant_id = (SELECT app_current_tenant_id()))
    WITH CHECK (tenant_id = (SELECT app_current_tenant_id()));
  ```

  `app_current_tenant_id()` reads `current_setting('app.tenant_id', true)`. With no setting it returns NULL, which matches no rows. Reads, updates and deletes are filtered, and inserts or updates that would move a row to another tenant are rejected.

- `users` (global identities) are visible only when they have a membership in the current tenant. `permissions` (global catalog) is read-only to the app.
- **Boot check**: `PrismaService.onApplicationBootstrap()` checks whether the runtime role is a superuser, has `BYPASSRLS`, or owns tables (owners skip non-forced RLS). If so it refuses to start (`DATABASE_ROLE_CHECK=enforce`, the production default) or logs an error (`warn`, the development default).

### Database integrity across tenants

Each tenant-owned parent has a composite unique key `(tenant_id, id)`, and children reference it with **composite foreign keys**. For example, `membership_branches (tenant_id, branch_id) → branches (tenant_id, id)`. A row in tenant A can't point at a row in tenant B even if application code and RLS are both bypassed, for instance by a migration running as the owner. The e2e test `tenant-isolation.e2e-spec.ts` proves this.

## System context (Phase 1)

Some operations legitimately run without a tenant or across tenants:

| Operation                                            | Why it is cross-tenant                          |
| ---------------------------------------------------- | ----------------------------------------------- |
| Sign-in by email                                     | The tenant is not known until the user is found |
| Listing "your businesses" after sign-in              | One user, many tenants                          |
| Creating a tenant (onboarding)                       | The tenant doesn't exist yet                    |
| Inviting a user whose email already exists elsewhere | `users` row is global                           |
| Platform administration                              | Spans tenants by definition                     |

A separate **`SystemPrismaService`** connects as a distinct role (`salon_system`, with `BYPASSRLS` but not a superuser) through `DATABASE_SYSTEM_URL`. Only `database`, `auth`, `users` (identity and invitations: a user isn't in a tenant yet when they sign in or accept), `tenants` (onboarding) and `platform` may import it, which is enforced by an ESLint `no-restricted-imports` rule in `apps/api/eslint.config.js` and code review. Changes it makes to tenant data (onboarding, accepted invitations, suspensions) are audited. Keeping two clients makes "this code is unscoped" visible in the constructor, instead of being a flag someone can flip.

## Branch-level access

RLS isolates **tenants**. Branch restrictions inside a tenant are an authorization rule, enforced in the API:

- `tenant_memberships.all_branches = true` lets the user act in every branch, including future ones.
- Otherwise the user may act only in the branches listed in `membership_branches`.
- The Phase 1 permissions guard loads this into `RequestPrincipal.branchAccess`. Branch-scoped services add `branchId IN (...)` filters, and reject writes to other branches with 403.

Branch access isn't pushed into RLS: branch rules change with roles and are easier to test and explain in application code. The tenant boundary is the one that must never fail, so that one lives in the database.

## Platform support access (gap G-6)

Platform staff don't get standing access to tenant data. Phase 1 designs, and Phase 9 builds, time-boxed support sessions. A platform admin requests access to a tenant with a reason, and the session is audited and expires. Within it, requests carry a tenant context exactly like a tenant user's, with a `support: true` flag on the principal.

## Tenant-specific configuration

The `tenants` row holds only the settings needed everywhere: country, currency, timezone and default locale. Phase 1 adds `business_settings`: tax rates, service charge, invoice format, numbering, branding and notification preferences. Branches may override timezone (`branches.timezone`) and, later, prices and opening hours. Defaults for new tenants come from API configuration, never from database defaults or hard-coded constants ([14-localization.md](14-localization.md)).

## Checklist for every new tenant-owned table

1. `tenant_id uuid NOT NULL` with FK to `tenants`, plus `@@unique([tenantId, id])` if other tables will reference it.
2. References to other tenant-owned rows use **composite** FKs `(tenant_id, x_id)`.
3. Index starting with `tenant_id` for every common filter.
4. In the migration: `ENABLE ROW LEVEL SECURITY`, the `tenant_isolation` policy, and an explicit `GRANT` to `salon_app` for only the operations needed.
5. Access only via `withTenant` / `withCurrentTenant`.
6. Add the table to the isolation e2e test.
