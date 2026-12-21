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

## Phase 2: implemented schema

Every table also has `tenant_id` and references its parents with composite `(tenant_id, id)` keys, so no row can point into another business.

```mermaid
erDiagram
    branches ||--o{ branch_business_hours : "opens"
    branches ||--o{ branch_closures : "closed on"
    branches ||--o{ resources : has
    branches ||--o{ employees : "home branch"
    users |o--o| employees : "login (optional)"
    employees ||--o{ employee_services : "skilled in"
    services ||--o{ employee_services : ""
    employees ||--o{ employee_shifts : works
    branches ||--o{ employee_shifts : at
    employees ||--o{ employee_leaves : takes
    employees ||--o{ employee_attendance : clocks
    service_categories |o--o{ services : groups
    services ||--o{ service_branch_prices : "priced at"
    branches ||--o{ service_branch_prices : ""
    services ||--o{ service_addons : suggests
    services ||--o{ service_resources : needs
    resources ||--o{ service_resources : ""
    customers ||--o{ customer_notes : has
    customers |o--o{ customers : "merged into"
    branches ||--o{ appointments : at
    customers |o--o{ appointments : books
    appointments ||--|{ appointment_services : contains
    services ||--o{ appointment_services : "booked as"
    employees ||--o{ appointment_services : performs
    resources |o--o{ appointment_services : uses
    appointments ||--o{ appointment_status_history : tracks
```

### Referential actions (Phase 2)

| Relationship                                                           | On delete | Reason                                                                 |
| ---------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------- |
| hours, closures, branch prices, shifts → branch                        | CASCADE   | Configuration of the branch                                            |
| resources, employees, appointments, attendance → branch                | RESTRICT  | History refers to them; branches are soft-deleted                      |
| notes → customer; lines, status history → appointment                  | CASCADE   | Part of the parent                                                     |
| appointments → customer; customer → merged-into customer               | RESTRICT  | Clients are soft-deleted; history must keep pointing somewhere         |
| skills, shifts, leave, attendance → employee                           | CASCADE   | Part of the person (employees are soft-deleted in practice)            |
| appointment lines → service, employee, resource                        | RESTRICT  | Past bookings keep what was booked                                     |
| branch prices, add-ons, service resources, skills → service / resource | CASCADE   | Join rows                                                              |
| services → category                                                    | RESTRICT  | Deleting a category un-categorises its services first (in the service) |
| employee → user (login)                                                | SET NULL  | A deleted login leaves the staff profile                               |

## Phase 3: implemented schema

Composite `(tenant_id, …)` keys as before. Financial rows are never deleted by the app, so every relationship into them is `RESTRICT`.

```mermaid
erDiagram
    branches ||--o{ document_sequences : numbers
    branches ||--o{ invoices : issues
    customers |o--o{ invoices : "billed to"
    appointments |o--o{ invoices : "checked out by (one live)"
    invoices ||--|{ invoice_items : lines
    services |o--o{ invoice_items : "sold as"
    appointment_services |o--o{ invoice_items : "billed as"
    employees |o--o{ invoice_items : performed
    invoice_items ||--o{ invoice_taxes : taxed
    tax_rates ||--o{ invoice_taxes : "copied from"
    invoices ||--o{ invoice_tips : tips
    employees ||--o{ invoice_tips : receives
    invoices ||--o{ payments : "paid / refunded"
    payment_methods ||--o{ payments : via
    payments |o--o| payments : "reversed by"
    invoices ||--o{ credit_notes : "corrected by"
    credit_notes ||--|{ credit_note_items : lines
    invoice_items ||--o{ credit_note_items : credits
    credit_notes ||--o{ payments : "paid out by"
    invoice_items |o--o| gift_vouchers : sells
    customers |o--o{ gift_vouchers : bought
    gift_vouchers ||--o{ gift_voucher_transactions : ledger
    gift_vouchers |o--o{ payments : "pays with"
    branches ||--o{ cash_drawer_sessions : "cash drawer"
    cash_drawer_sessions ||--o{ cash_drawer_movements : "cash in / out"
    cash_drawer_sessions |o--o{ payments : "cash in drawer"
```

### Referential actions (Phase 3)

| Relationship                                                                       | On delete | Reason                                                          |
| ---------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------- |
| everything into invoices, items, payments, credit notes, vouchers, drawer sessions | RESTRICT  | Financial history is permanent (corrections are new rows)       |
| invoices → customer, appointment; items → service, appointment line, employee      | RESTRICT  | Clients, services and staff are soft-deleted; history stays     |
| invoice taxes → tax rate; payments → payment method                                | RESTRICT  | Rates and methods are deactivated, not deleted                  |
| document sequences, tax rates, payment methods, idempotency keys → tenant / branch | RESTRICT  | Branches and businesses with sales are deactivated, not deleted |

## Phase 4: implemented schema

Composite `(tenant_id, …)` keys as before. The commission ledger and locked payrolls are permanent, so relationships into them are `RESTRICT`; a draft run's payslips and lines go with it.

```mermaid
erDiagram
    employees |o--o{ commission_rules : "own rule"
    services |o--o{ commission_rules : targets
    service_categories |o--o{ commission_rules : targets
    commission_rules ||--o{ commission_rule_tiers : tiers
    commission_rules |o--o{ commissions : "computed by (frozen)"
    employees ||--o{ commissions : earns
    branches ||--o{ commissions : at
    invoices |o--o{ commissions : "earned on"
    invoice_items |o--o{ commissions : "per line"
    credit_notes |o--o{ commissions : "taken back by"
    commissions |o--o{ commissions : "reversed by"
    payrolls |o--o{ commissions : "paid out by"
    employees ||--o{ salary_structures : "paid by"
    salary_structures ||--o{ salary_structure_items : lines
    employees ||--o{ employee_advances : borrows
    payroll_periods ||--o{ payrolls : payslips
    employees ||--o{ payrolls : "paid in"
    branches ||--o{ payrolls : "home branch"
    payrolls ||--o{ payroll_items : lines
    employee_advances |o--o{ payroll_items : "recovered by"
```

### Referential actions (Phase 4)

| Relationship                                                              | On delete | Reason                                                                |
| ------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------- |
| tiers → rule; structure items → structure                                 | CASCADE   | Replaced as a set with their parent                                   |
| payrolls → run; payroll items → payroll                                   | CASCADE   | Only draft runs can be deleted (trigger); their payslips go with them |
| commissions → invoice, line, credit note, rule, payroll, employee, branch | RESTRICT  | The ledger is permanent; rules are switched off, not deleted          |
| payroll items → advance; advances, structures, payrolls → employee        | RESTRICT  | Staff are soft-deleted; pay history stays                             |

## Phase 5: implemented schema

Composite `(tenant_id, …)` keys as before. Sold packages and memberships, the session ledger and the points ledger are permanent history, so relationships into them are `RESTRICT`; only a package's catalogue sessions are replaced as a set.

```mermaid
erDiagram
    service_packages ||--|{ package_services : includes
    services ||--o{ package_services : "session of"
    service_packages ||--o{ customer_packages : "sold as"
    customers ||--o{ customer_packages : owns
    invoice_items ||--o| customer_packages : "sold on"
    customer_packages ||--|{ customer_package_items : sessions
    services ||--o{ customer_package_items : "session of"
    customer_package_items ||--o{ package_usages : "used by"
    invoice_items ||--o{ package_usages : "used on"
    employees |o--o{ package_usages : "work done by"
    package_usages |o--o| package_usages : "given back by"
    membership_plans ||--o{ customer_memberships : "sold as"
    customers ||--o{ customer_memberships : holds
    invoice_items ||--o| customer_memberships : "sold on"
    customer_memberships |o--o{ invoices : "discounted"
    customers ||--o{ loyalty_transactions : ledger
    invoices |o--o{ loyalty_transactions : "earned on"
    payments |o--o| loyalty_transactions : "spent by"
    credit_notes |o--o{ loyalty_transactions : "taken back by"
    loyalty_transactions |o--o{ loyalty_transactions : "reversed by"
```

### Referential actions (Phase 5)

| Relationship                                                                                    | On delete | Reason                                                    |
| ----------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------- |
| package services → package                                                                      | CASCADE   | Replaced as a set with the package                        |
| customer packages and memberships → client, catalogue, invoice, line; items → package, service  | RESTRICT  | What was sold is permanent; catalogue entries are retired |
| usages → package, item, invoice, line, employee; points → client, invoice, payment, credit note | RESTRICT  | Ledgers are permanent (corrections are new rows)          |
| invoices → customer membership                                                                  | RESTRICT  | The sale keeps the membership that priced it              |

## Phase 6: implemented schema

Composite `(tenant_id, …)` keys as before. The stock ledger and the documents that wrote it are permanent history, so every relationship is `RESTRICT`: products, suppliers and categories are retired, not deleted.

```mermaid
erDiagram
    product_categories |o--o{ products : groups
    products ||--o{ product_batches : "lots of"
    services ||--o{ service_recipe_items : uses
    products ||--o{ service_recipe_items : "used by"
    branches ||--o{ stock_balances : holds
    products ||--o{ stock_balances : "held as"
    branches ||--o{ stock_movements : at
    products ||--o{ stock_movements : moves
    product_batches |o--o{ stock_movements : "of batch"
    goods_receipts |o--o{ stock_movements : "received by"
    invoice_items |o--o{ stock_movements : "sold or used by"
    credit_notes |o--o{ stock_movements : "restocked by"
    stock_adjustments |o--o{ stock_movements : "adjusted by"
    stock_transfers |o--o{ stock_movements : "moved by"
    stock_movements |o--o{ stock_movements : "returned by"
    suppliers ||--o{ purchase_orders : "ordered from"
    branches ||--o{ purchase_orders : "deliver to"
    purchase_orders ||--|{ purchase_order_items : lines
    purchase_orders |o--o{ goods_receipts : "filled by"
    goods_receipts ||--|{ goods_receipt_items : lines
    purchase_order_items |o--o{ goods_receipt_items : "delivered as"
    stock_transfers ||--|{ stock_transfer_items : lines
    products |o--o{ invoice_items : "sold as"
```

### Referential actions (Phase 6)

| Relationship                                                                                                     | On delete | Reason                                                                                |
| ---------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------- |
| movements → branch, product, batch, receipt, invoice, line, credit note, adjustment, transfer, reversed movement | RESTRICT  | The ledger is permanent (corrections are new movements)                               |
| products → category; recipe items → service, product                                                             | RESTRICT  | Categories are deleted only when empty; recipe items are replaced as a set by the API |
| orders, receipts, transfers and their lines → branch, supplier, product, order line, batch                       | RESTRICT  | Purchasing and transfer documents are permanent                                       |
| invoice items → product                                                                                          | RESTRICT  | The sale keeps the product it sold                                                    |

## Phase 7: implemented schema

```mermaid
erDiagram
    tenants ||--o{ expense_categories : "groups costs"
    branches ||--o{ expenses : "spent at"
    expense_categories ||--o{ expenses : classifies
    expenses ||--o{ expense_attachments : "receipts"
```

### Referential actions (Phase 7)

| Relationship                  | On delete | Reason                                                                 |
| ----------------------------- | --------- | ---------------------------------------------------------------------- |
| expenses → branch, category   | RESTRICT  | Expenses are voided, never deleted; categories are retired             |
| expense attachments → expense | RESTRICT  | A receipt is removed explicitly (and only while the expense is active) |

## Target domain model (later phases, planned)

A planning diagram for the parts not yet implemented (Phases 2–7 above are built). Every entity carries `tenant_id`; most carry `branch_id`.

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

    products ||--o{ stock_movements : moves
    branches ||--o{ stock_movements : at
    suppliers ||--o{ purchase_orders : receives
    purchase_orders ||--|{ purchase_order_items : lines
    products ||--o{ purchase_order_items : ordered
```
