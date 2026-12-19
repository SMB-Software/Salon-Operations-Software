# 07 — Database Relationships

## Phase 0: implemented schema

This diagram matches [schema.prisma](../apps/api/prisma/schema.prisma) exactly. Composite foreign keys are shown as their column pairs.

```mermaid
erDiagram
    tenants ||--o{ branches : "has"
    tenants ||--o{ tenant_memberships : "has members"
    tenants ||--o{ roles : "defines"
    users ||--o{ tenant_memberships : "belongs to"
    users |o--o{ user_roles : "assigned_by"
    tenant_memberships ||--o{ user_roles : "(tenant_id, user_id)"
    tenant_memberships ||--o{ membership_branches : "(tenant_id, user_id)"
    branches ||--o{ membership_branches : "(tenant_id, branch_id)"
    roles ||--o{ user_roles : "(tenant_id, role_id)"
    roles ||--o{ role_permissions : "(tenant_id, role_id)"
    permissions ||--o{ role_permissions : "granted in"

    tenants {
        uuid id PK
        varchar name
        varchar slug UK
        varchar legal_name
        tenant_status status
        char country_code
        char currency_code
        varchar timezone
        varchar default_locale
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }
    branches {
        uuid id PK
        uuid tenant_id FK
        varchar name
        varchar code "UK with tenant_id"
        branch_status status
        varchar phone
        varchar email
        varchar address_line1
        varchar city
        varchar region
        varchar timezone "overrides tenant"
        timestamptz deleted_at
    }
    users {
        uuid id PK
        varchar email UK "lowercase"
        varchar password_hash "argon2id, nullable"
        varchar full_name
        varchar phone
        user_status status
        platform_role platform_role "nullable"
        varchar preferred_locale
        timestamptz email_verified_at
        timestamptz last_login_at
        timestamptz deleted_at
    }
    tenant_memberships {
        uuid id PK
        uuid tenant_id FK
        uuid user_id FK
        membership_status status
        boolean all_branches
        timestamptz invited_at
        timestamptz joined_at
    }
    membership_branches {
        uuid tenant_id PK
        uuid user_id PK
        uuid branch_id PK
    }
    roles {
        uuid id PK
        uuid tenant_id FK
        varchar key "UK with tenant_id"
        varchar name
        boolean is_system
    }
    permissions {
        uuid id PK
        varchar key UK
        permission_scope scope
        varchar description
    }
    role_permissions {
        uuid tenant_id
        uuid role_id PK
        uuid permission_id PK
    }
    user_roles {
        uuid tenant_id PK
        uuid user_id PK
        uuid role_id PK
        uuid assigned_by_id FK
    }
```

### Referential actions

| Relationship                           | On delete | Reason                                                     |
| -------------------------------------- | --------- | ---------------------------------------------------------- |
| branch → tenant                        | RESTRICT  | Tenants are soft-deleted; a hard delete must be deliberate |
| membership → tenant, user              | RESTRICT  | Same                                                       |
| role → tenant                          | RESTRICT  | Same                                                       |
| membership_branch → membership, branch | CASCADE   | Part of the membership                                     |
| role_permission → role                 | CASCADE   | Part of the role                                           |
| role_permission → permission           | RESTRICT  | Retiring a permission is a migration                       |
| user_role → membership                 | CASCADE   | Removing a member removes their role assignments           |
| user_role → role                       | RESTRICT  | A role in use can't be deleted; reassign first             |
| user_role.assigned_by → user           | SET NULL  | Audit log keeps the full history                           |

## Target domain model (Phases 2–6, planned)

A planning diagram, not yet implemented. Every entity carries `tenant_id`; most carry `branch_id`.

```mermaid
erDiagram
    branches ||--o{ employees : "home branch"
    tenant_memberships |o--o| employees : "login (optional)"
    customers ||--o{ appointments : books
    branches ||--o{ appointments : at
    appointments ||--|{ appointment_services : contains
    services ||--o{ appointment_services : "booked as"
    employees ||--o{ appointment_services : performs
    resources |o--o{ appointment_services : uses
    appointments ||--o{ appointment_status_history : tracks
    service_categories ||--o{ services : groups
    employees ||--o{ employee_services : "skilled in"
    services ||--o{ employee_services : ""

    appointments |o--o| invoices : "billed by"
    customers |o--o{ invoices : "billed to"
    invoices ||--|{ invoice_items : lines
    invoices ||--o{ payments : "paid by"
    payment_methods ||--o{ payments : via
    invoice_items ||--o{ commissions : earns
    employees ||--o{ commissions : receives
    commission_rules ||--o{ commissions : "calculated by"

    service_packages ||--|{ package_services : includes
    customers ||--o{ customer_packages : owns
    customer_packages ||--o{ package_usages : "used in"
    customers ||--o{ loyalty_transactions : ledger

    products ||--o{ stock_movements : moves
    branches ||--o{ stock_movements : at
    suppliers ||--o{ purchase_orders : receives
    purchase_orders ||--|{ purchase_order_items : lines
    products ||--o{ purchase_order_items : ordered
```
