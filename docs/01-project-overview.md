# 01 — Project Overview

## What we are building

A multi-tenant SaaS platform that runs the daily operations of beauty businesses: hair salons, beauty salons, spas, bridal studios, nail studios and wellness centres. One deployment serves many independent businesses (**tenants**). Each tenant's data is isolated, and each tenant configures its own branches, staff, services, prices, taxes and locale.

The first target market is Sri Lanka (LKR, Asia/Colombo, English/Sinhala/Tamil). Nothing Sri Lanka-specific is hard-coded: every market setting is tenant configuration (see [14-localization.md](14-localization.md)).

## Who uses it

| Persona              | Typical device                      | Needs                                                       |
| -------------------- | ----------------------------------- | ----------------------------------------------------------- |
| Business owner       | Laptop, phone                       | Revenue, staff performance, multi-branch overview, settings |
| Branch manager       | Laptop, tablet                      | Daily schedule, staff rosters, branch sales, stock          |
| Receptionist         | Desktop or tablet at the front desk | Fast booking, check-in, billing, customer lookup            |
| Beautician / stylist | Phone                               | Own schedule, own commissions                               |
| Accountant           | Laptop                              | Invoices, payments, expenses, payroll, reports              |
| Inventory manager    | Laptop, tablet                      | Stock levels, purchase orders, suppliers                    |
| Platform staff (us)  | Laptop                              | Tenant onboarding, support, suspension                      |

Most front-desk users are not technical. The UI is designed for speed and clarity over density (see [12-ui-ux-design-system.md](12-ui-ux-design-system.md)).

## Product scope (all phases)

Appointments, CRM, services, staff, commissions, payroll, packages and memberships, loyalty, POS and billing, payments, inventory, suppliers, expenses, financial reporting, analytics, multi-branch, notifications (SMS / WhatsApp / email), marketing, and platform administration. The order of delivery is in [15-development-roadmap.md](15-development-roadmap.md).

## Guiding principles

1. **Tenant isolation is non-negotiable.** Enforced in three layers: authenticated tenant context, scoped data access, and PostgreSQL row-level security ([05-multi-tenancy-design.md](05-multi-tenancy-design.md)).
2. **The API owns the business rules.** The browser never talks to the database. Supabase is used as managed PostgreSQL (and, later, file storage), not as a backend-as-a-service.
3. **Financial records are immutable history.** Invoices and payments are corrected with new records (voids, refunds, adjustments), never edited in place.
4. **Modular monolith.** One deployable NestJS API with strict module boundaries. No microservices ([20-architecture-decisions.md](20-architecture-decisions.md), ADR-001).
5. **Build phase by phase.** Each phase ships working, tested modules. No placeholder code that looks functional but is not.

## Current status

**Phase 0 (foundation) is complete.** See the "Phase 0 status" section of [15-development-roadmap.md](15-development-roadmap.md) for exactly what exists and what is deferred.

## Repository map

```
apps/api          NestJS API (modular monolith, Prisma, PostgreSQL)
apps/web          Next.js web app (App Router, Tailwind, shadcn/ui)
packages/shared   Framework-free contracts shared by both apps (permission keys, API envelope types)
packages/config   Shared TypeScript and ESLint configuration
docs/             This documentation set
infrastructure/   Local Docker support files (Postgres init scripts)
scripts/          Repository utility scripts
.github/          CI workflow
```

## Documentation index

| #   | Document                                                             | Purpose                               |
| --- | -------------------------------------------------------------------- | ------------------------------------- |
| 01  | Project overview                                                     | This page                             |
| 02  | [Business requirements](02-business-requirements.md)                 | Functional scope, rules, gaps found   |
| 03  | [System architecture](03-system-architecture.md)                     | Big picture, request flow, module map |
| 04  | [Technology stack](04-technology-stack.md)                           | Versions and why                      |
| 05  | [Multi-tenancy design](05-multi-tenancy-design.md)                   | Isolation model and enforcement       |
| 06  | [Database design](06-database-design.md)                             | Conventions and the current schema    |
| 07  | [Database relationships](07-database-relationships.md)               | ER diagrams, current and planned      |
| 08  | [Authentication & authorization](08-authentication-authorization.md) | Auth decision, tokens, RBAC           |
| 09  | [Frontend architecture](09-frontend-architecture.md)                 | Next.js structure and patterns        |
| 10  | [Backend architecture](10-backend-architecture.md)                   | NestJS structure and patterns         |
| 11  | [API standards](11-api-standards.md)                                 | URL, envelope, errors, pagination     |
| 12  | [UI/UX design system](12-ui-ux-design-system.md)                     | Tokens, components, patterns          |
| 13  | [Security guidelines](13-security-guidelines.md)                     | Controls and rules                    |
| 14  | [Localization](14-localization.md)                                   | Languages, currency, time, phone      |
| 15  | [Development roadmap](15-development-roadmap.md)                     | Phases 0–9                            |
| 16  | [Testing strategy](16-testing-strategy.md)                           | Test levels and tooling               |
| 17  | [Deployment strategy](17-deployment-strategy.md)                     | Environments, hosting, migrations     |
| 18  | [Coding standards](18-coding-standards.md)                           | Conventions                           |
| 19  | [Module development guidelines](19-module-development-guidelines.md) | How to add a module                   |
| 20  | [Architecture decisions](20-architecture-decisions.md)               | ADR log                               |
