# 08 — Authentication & Authorization

## Decision: NestJS-managed authentication (not Supabase Auth)

ADR-003. One authentication system, owned by the API.

| Criterion                                                                  | NestJS-managed                                                            | Supabase Auth                                                                                                 |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Multi-tenant model (one user, many tenants, per-tenant roles and branches) | Native: tenant selection and permissions are part of our token            | Users live in `auth.users`; tenant, roles and branches still need our tables plus custom JWT claims hooks     |
| Business rules in one place (brief: "NestJS must own authorization")       | Yes                                                                       | Split between Supabase hooks and the API                                                                      |
| Vendor portability                                                         | Plain PostgreSQL; moves to any host                                       | Tied to Supabase's auth schema and JWT secret                                                                 |
| RLS integration                                                            | Our `app.tenant_id` setting via `salon_app`                               | Would push us toward PostgREST-style `auth.uid()` policies and browser DB access, which we rule out (ADR-004) |
| Effort                                                                     | Higher: we build flows ourselves (well-trodden; argon2, JWT, rate limits) | Lower for basic sign-in                                                                                       |
| Social login / SMS OTP                                                     | Add later with Passport strategies or a provider                          | Built in                                                                                                      |

The deciding factor is the tenant and branch model: our authorization depends on data that lives in our schema, and the brief requires the API to own it. Supabase Auth is **not** enabled. If social or SMS-OTP sign-in becomes a requirement, add it as an extra sign-in method in the API. Don't add a second identity system.

## Token design (Phase 1)

| Token         | Format                                                                             | Lifetime                          | Stored where                                                                                                      | Sent how                           |
| ------------- | ---------------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Access token  | JWT, HS256 (`JWT_ACCESS_SECRET`; move to EdDSA/JWKS if other services ever verify) | 15 min                            | Browser **memory** only (Zustand store), never localStorage                                                       | `Authorization: Bearer`            |
| Refresh token | 256-bit random, opaque                                                             | 30 days sliding, 90 days absolute | DB: **SHA-256 hash** in `auth_sessions`. Browser: `HttpOnly; Secure; SameSite=Strict` cookie, `Path=/api/v1/auth` | Cookie, only to the auth endpoints |

Access-token claims: `sub` (user id), `tid` (active tenant id, or absent for platform-only sessions), `sid` (session id), `prl` (platform role, if any), `iat`, `exp`. Permissions are **not** embedded: the guard loads them per request from a short-lived cache keyed by `(tid, sub)`, so role changes apply within seconds rather than at token expiry.

**Refresh rotation with reuse detection.** Every refresh issues a new refresh token and invalidates the old one. If an already-used token is presented again, the whole session family is revoked: someone has stolen a token.

**Deployment requirement.** The web app and API must share a registrable domain (e.g. `app.example.lk` and `api.example.lk`) so the `SameSite=Strict` refresh cookie is first-party. On page load the web app calls `POST /auth/refresh` to obtain an access token.

**CSRF.** Only the refresh and sign-out endpoints accept cookies, and they are protected by `SameSite=Strict` and an `Origin` allow-list check. Every other endpoint authenticates with the bearer header, which browsers never attach automatically, so they aren't CSRF-exposed.

## Flows (Phase 1)

| Flow                    | Endpoint(s)                                               | Notes                                                                                                                                                                                                                |
| ----------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in                 | `POST /auth/sign-in`                                      | Email + password → access token + refresh cookie + list of the user's active tenants. Auto-selects the tenant if there is only one. Generic error message; constant-time compare; rate limited per IP and per email. |
| Select / switch tenant  | `POST /auth/switch-tenant`                                | Verifies an `ACTIVE` membership in an `ACTIVE` tenant; issues an access token with the new `tid`.                                                                                                                    |
| Refresh                 | `POST /auth/refresh`                                      | Rotation as above.                                                                                                                                                                                                   |
| Sign out                | `POST /auth/sign-out`                                     | Revokes the session; clears the cookie. "Sign out everywhere" revokes all sessions.                                                                                                                                  |
| Invite & accept         | `POST /users/invitations`, `POST /auth/accept-invite`     | Single-use hashed token, 72 h expiry. Accepting sets the password and activates the user and membership.                                                                                                             |
| Verify email            | `POST /auth/verify-email`                                 | Single-use hashed token.                                                                                                                                                                                             |
| Forgot / reset password | `POST /auth/forgot-password`, `POST /auth/reset-password` | Always responds 202 (no account enumeration); token 30 min; reset revokes all sessions.                                                                                                                              |
| Current user            | `GET /auth/me`                                            | User, active tenant, permissions, branch access, used to build the UI.                                                                                                                                               |

Passwords: **argon2id** (`@node-rs/argon2`, m=19 MiB, t=2, p=1, OWASP baseline), minimum 10 characters, checked against a common-password list. No composition rules.

## Authorization model (RBAC)

```
User ──< TenantMembership >── Tenant
             │  ├── all_branches / MembershipBranch ──> Branch
             │  └──< UserRole >── Role ──< RolePermission >── Permission
             │
users.platform_role ──> PLATFORM_ROLE_PERMISSIONS (code)
```

- **Permissions** are code-defined keys (`<resource>.<action>`) in [permissions.ts](../packages/shared/src/permissions.ts), seeded into `permissions`. Add a key in the same change as the code that checks it.
- **Roles** are per-tenant data. On tenant creation, the definitions in [roles.ts](../packages/shared/src/roles.ts) (`SYSTEM_TENANT_ROLES`) are copied in with `is_system = true`. Tenants can rename them and change their permissions, and can create custom roles. System roles can't be deleted. Business Owner always holds every tenant permission. A tenant must always have at least one active Business Owner (BR-U7).
- **Effective permissions** = union of the permissions of all the member's roles in the active tenant.
- **Branch access** = all branches, or the `membership_branches` list ([05-multi-tenancy-design.md](05-multi-tenancy-design.md#branch-level-access)).
- **Platform roles**: `users.platform_role` (`SUPER_ADMIN`, `PLATFORM_ADMIN`) map to platform permissions in code. They grant access to platform endpoints (`/platform/...`), **not** to tenant data.

### Default role → permission matrix (Phase 1–7 catalog)

| Permission              | Owner | Admin | Branch Mgr | Reception | Beautician | Accountant | Inventory |
| ----------------------- | :---: | :---: | :--------: | :-------: | :--------: | :--------: | :-------: |
| dashboard.view          |   ✓   |   ✓   |     ✓      |     ✓     |     ✓      |     ✓      |     ✓     |
| branches.view           |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |     ✓     |
| branches.manage         |   ✓   |   ✓   |            |           |            |            |           |
| users.view              |   ✓   |   ✓   |     ✓      |           |            |            |           |
| users.manage            |   ✓   |   ✓   |            |           |            |            |           |
| roles.view              |   ✓   |   ✓   |     ✓      |           |            |            |           |
| roles.manage            |   ✓   |       |            |           |            |            |           |
| settings.view           |   ✓   |   ✓   |     ✓      |           |            |     ✓      |           |
| settings.manage         |   ✓   |   ✓   |            |           |            |            |           |
| audit-logs.view         |   ✓   |   ✓   |            |           |            |     ✓      |           |
| **Phase 2**             |       |       |            |           |            |            |           |
| customers.view          |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |           |
| customers.manage        |   ✓   |   ✓   |     ✓      |     ✓     |            |            |           |
| customers.merge         |   ✓   |   ✓   |     ✓      |           |            |            |           |
| employees.view          |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |           |
| employees.manage        |   ✓   |   ✓   |     ✓      |           |            |            |           |
| attendance.record       |   ✓   |   ✓   |     ✓      |     ✓     |            |            |           |
| services.view           |   ✓   |   ✓   |     ✓      |     ✓     |     ✓      |     ✓      |     ✓     |
| services.manage         |   ✓   |   ✓   |            |           |            |            |           |
| appointments.view       |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |           |
| appointments.view-own   |   ✓   |   ✓   |     ✓      |     ✓     |     ✓      |            |           |
| appointments.create     |   ✓   |   ✓   |     ✓      |     ✓     |            |            |           |
| appointments.update     |   ✓   |   ✓   |     ✓      |     ✓     |            |            |           |
| appointments.cancel     |   ✓   |   ✓   |     ✓      |     ✓     |            |            |           |
| **Phase 3**             |       |       |            |           |            |            |           |
| sales.view              |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |           |
| sales.create            |   ✓   |   ✓   |     ✓      |     ✓     |            |            |           |
| sales.discount          |   ✓   |   ✓   |     ✓      |           |            |            |           |
| sales.void              |   ✓   |   ✓   |     ✓      |           |            |            |           |
| sales.refund            |   ✓   |   ✓   |     ✓      |           |            |            |           |
| cash-drawer.manage      |   ✓   |   ✓   |     ✓      |     ✓     |            |            |           |
| reports.view            |   ✓   |   ✓   |     ✓      |           |            |     ✓      |           |
| **Phase 4**             |       |       |            |           |            |            |           |
| commissions.view        |   ✓   |   ✓   |     ✓      |           |            |     ✓      |           |
| commissions.view-own    |   ✓   |   ✓   |     ✓      |     ✓     |     ✓      |     ✓      |     ✓     |
| commissions.manage      |   ✓   |   ✓   |            |           |            |            |           |
| payroll.view            |   ✓   |   ✓   |            |           |            |     ✓      |           |
| payroll.view-own        |   ✓   |   ✓   |     ✓      |     ✓     |     ✓      |     ✓      |     ✓     |
| payroll.manage          |   ✓   |   ✓   |            |           |            |     ✓      |           |
| payroll.approve         |   ✓   |       |            |           |            |            |           |
| **Phase 5**             |       |       |            |           |            |            |           |
| packages.view           |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |           |
| packages.manage         |   ✓   |   ✓   |            |           |            |            |           |
| memberships.view        |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |           |
| memberships.manage      |   ✓   |   ✓   |            |           |            |            |           |
| loyalty.view            |   ✓   |   ✓   |     ✓      |     ✓     |            |     ✓      |           |
| loyalty.manage          |   ✓   |   ✓   |            |           |            |            |           |
| **Phase 6**             |       |       |            |           |            |            |           |
| inventory.view          |   ✓   |   ✓   |     ✓      |           |            |     ✓      |     ✓     |
| inventory.manage        |   ✓   |   ✓   |            |           |            |            |     ✓     |
| inventory.adjust        |   ✓   |   ✓   |     ✓      |           |            |            |     ✓     |
| inventory.transfer      |   ✓   |   ✓   |     ✓      |           |            |            |     ✓     |
| purchase-orders.manage  |   ✓   |   ✓   |     ✓      |           |            |            |     ✓     |
| purchase-orders.receive |   ✓   |   ✓   |     ✓      |           |            |            |     ✓     |
| suppliers.view          |   ✓   |   ✓   |     ✓      |           |            |     ✓      |     ✓     |
| suppliers.manage        |   ✓   |   ✓   |            |           |            |            |     ✓     |
| **Phase 7**             |       |       |            |           |            |            |           |
| expenses.view           |   ✓   |   ✓   |     ✓      |           |            |     ✓      |           |
| expenses.manage         |   ✓   |   ✓   |     ✓      |           |            |     ✓      |           |
| reports.financial.view  |   ✓   |   ✓   |            |           |            |     ✓      |           |
| reports.export          |   ✓   |   ✓   |     ✓      |           |            |     ✓      |           |
| data.export             |   ✓   |       |            |           |            |            |           |
| online-booking.manage   |   ✓   |   ✓   |            |           |            |            |           |

Phase 3 keys: `sales.create` checks out and takes payments; `sales.discount` is needed for any discount (the reason is audited); `sales.void` and `sales.refund` are separate so a business can let managers refund but not void; `cash-drawer.manage` opens, moves and closes the drawer; `reports.view` reads the sales reports. Tax rates and payment methods are business settings (`settings.view` / `settings.manage`). The migration grants the new keys to existing system roles, so businesses created before Phase 3 get them too.

Phase 4 keys: `commissions.view` reads everyone's statements and the monthly summary (at the branches the member can access); `commissions.view-own` reads one's own statement (the staff profile linked to the login); `commissions.manage` edits rules and records adjustments. `payroll.view` reads runs, set-up and payslips; `payroll.manage` maintains salaries, statutory contributions and advances, and calculates, recalculates and edits draft runs; `payroll.approve` approves, reopens and locks a run and is held by the Business Owner only, so whoever prepares a payroll cannot also approve it. Payroll is business-wide: every payroll endpoint except one's own payslips also needs access to all branches (403 otherwise). `payroll.view-own` shows one's own payslips once their run is locked. The migration grants the new keys to existing system roles.

Phase 5 keys: `packages.view`, `memberships.view` and `loyalty.view` read the catalogue, plans and programme and clients' packages, memberships and points; the matching `.manage` keys edit the catalogue, plans and programme, change a package's expiry, cancel a package or membership and adjust points. Selling and using them needs only `sales.create`: the till reads the active catalogue, the chosen client's usable packages and current memberships, the programme and the client's points with `sales.create` as an alternative to the `.view` key (`@RequireAnyPermission`). Discounts on a package session are refused (`REDEMPTION_NOT_DISCOUNTABLE`); a member discount needs no `sales.discount`, as it comes from the membership. The migration grants the new keys to existing system roles.

Phase 6 keys: `inventory.view` reads stock levels, low-stock alerts, the movement ledger, adjustments and transfers (at the branches the member can access); `inventory.manage` edits the catalogue (categories, products, prices, recipes) and the negative stock policy; `inventory.adjust` records adjustments and counts and sets a branch's reorder levels; `inventory.transfer` sends, receives and calls back transfers (receiving needs access to the destination, calling back to the source); `purchase-orders.manage` drafts, places, cancels and closes orders; `purchase-orders.receive` books goods received; `suppliers.view` and `suppliers.manage` read and edit suppliers. Selling products needs only `sales.create`: the till reads the retail list with `sales.create` as an alternative to `inventory.view`, and stock is taken by the sale itself. Restocking on a refund is part of `sales.refund`. The migration grants the new keys to existing system roles.

Phase 7 keys: `expenses.view` lists expenses and opens their receipts (at the branches the member can access); `expenses.manage` records, edits and voids expenses, attaches and removes receipts and edits categories; `reports.view` (Phase 3) opens the sales, daily sales and client benefits reports and the dashboard's sales section; `reports.financial.view` opens profit and loss, staff costs and the expense report and the dashboard's profit section (it reveals pay and margins, so branch managers don't hold it by default); the stock value report opens with `reports.financial.view` or `inventory.view`; `reports.export` downloads any report the member can open (and the expense list) as CSV or Excel, each download audited; `data.export` downloads the whole business's data (owner only).

Phase 9 keys: `online-booking.manage` turns online booking on, chooses the services, staff choice, booking window, cancellation cut-off and deposit (Owner and Admin); the settings page also opens with `settings.view`. The waitlist uses the appointment keys (`appointments.view` to list, `appointments.create` to add and cancel entries). Online deposits are part of sales: `sales.view` lists them, `sales.refund` refunds one, and using a paid deposit at checkout needs only `sales.create`. The public booking page, the manage-booking link and the payment provider's notices need no sign-in: they are `@Public()`, rate-limited, and scoped to one business by its booking slug or a signed link (see [security guidelines](13-security-guidelines.md)). The migration grants the new key to existing system roles.

Each later phase adds its module's keys and extends this matrix.

### Enforcement in the API

1. **`JwtAuthGuard`** (global): rejects every route without a valid access token unless it is marked `@Public()`. Verifies `sid` is not revoked and the membership is still `ACTIVE`, then fills `RequestContext.principal`.
2. **`PermissionsGuard`** (global): reads `@RequirePermissions(...)` metadata (all listed keys are required) or `@RequireAnyPermission(...)` (at least one). Missing permissions → 403 `FORBIDDEN`.
3. **Services** check resource-level rules the guard can't know about: branch access for the specific record, "own records only" for beauticians, and business invariants such as the last owner.
   Example: `appointments.view-own` (beauticians) shows only appointments with a line the caller works on (their linked employee profile); routes open to either key use `@RequireAnyPermission('appointments.view', 'appointments.view-own')`, and the service narrows the rows.
4. **RLS** guarantees tenant isolation underneath all of it.

The decorators `@Public()` and `@RequirePermissions()` already exist in Phase 0 ([modules/auth/decorators](../apps/api/src/modules/auth/decorators)), so endpoints are annotated from day one. Permission keys are type-checked against the catalog.

### Enforcement in the web app

Navigation items and buttons are hidden when the user lacks the permission (`GET /auth/me`). This is **convenience only**: the API is the authority.

## What exists after Phase 0, and what Phase 1 must build

| Exists (Phase 0)                                                                     | Phase 1                                                                                 |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Schema: users, memberships, roles, permissions, role/user assignments, branch access | `auth_sessions`, `verification_tokens`, `audit_logs` tables                             |
| Permission catalog and system role definitions (shared, unit-tested)                 | Seeding system roles on tenant creation                                                 |
| `@Public()`, `@RequirePermissions()` metadata                                        | `JwtAuthGuard`, `PermissionsGuard`, registered globally                                 |
| `RequestContext` with `RequestPrincipal`                                             | Populating it from the token                                                            |
| `PrismaService.withTenant()` + RLS                                                   | `SystemPrismaService` for sign-in and onboarding                                        |
| Login page UI (validates input; tells the user sign-in is not available yet)         | Wiring the form to `POST /auth/sign-in`, session store, route protection, token refresh |
