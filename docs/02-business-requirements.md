# 02 — Business Requirements

This document records what the product must do, the business rules that shape the data model, and the requirements that were **missing from the original brief** and have been added after analysis. Requirements are numbered so roadmap items and tests can reference them.

## 1. Tenancy and organisation

| ID    | Requirement                                                                                                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-T1 | A **tenant** is one independent business. All operational data belongs to exactly one tenant.                                                                                 |
| BR-T2 | A tenant has one or more **branches**. Most operational records (appointments, sales, stock) also belong to one branch.                                                       |
| BR-T3 | Tenants configure their own currency, timezone, default language, taxes, service charges, invoice format and branding.                                                        |
| BR-T4 | Platform staff can create, suspend and reactivate tenants. A suspended tenant's users cannot sign in; its data is kept.                                                       |
| BR-T5 | A person may belong to more than one tenant (e.g. a freelance stylist, or an owner of two separate businesses) with one login, and chooses the active business after sign-in. |
| BR-T6 | A tenant's data is never visible to another tenant, including through reports, search, exports, file links or error messages.                                                 |

## 2. Users, roles and permissions

| ID    | Requirement                                                                                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BR-U1 | Staff sign in with email and password. Passwords can be reset by email. Email addresses are verified.                                                                                                                                                  |
| BR-U2 | Owners invite staff by email; the invited person sets their own password.                                                                                                                                                                              |
| BR-U3 | Access is controlled by **roles**, each a set of **permissions**. Every tenant starts with system roles (Business Owner, Business Administrator, Branch Manager, Receptionist, Beautician, Accountant, Inventory Manager) and may create custom roles. |
| BR-U4 | A role assignment may be limited to specific branches (e.g. Branch Manager of Colombo 07 only).                                                                                                                                                        |
| BR-U5 | Platform roles (Super Admin, Platform Administrator) are separate from business roles. Platform staff do not see tenant operational data unless explicitly granted support access (see gap G-6).                                                       |
| BR-U6 | Every sensitive action (role change, price change, refund, void, stock adjustment, settings change) is written to an audit log with who, when, what and before/after values.                                                                           |
| BR-U7 | A tenant always has at least one active Business Owner; the last owner cannot be removed or demoted.                                                                                                                                                   |

## 3. Core salon operations

| ID    | Requirement                                                                                                                                                                                                                                                                          |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BR-O1 | **Customers**: profile, contact details, consent flags (SMS/WhatsApp/email marketing), notes, allergies and treatment notes, visit history, spending history. Phone number is the primary lookup key at the front desk.                                                              |
| BR-O2 | **Services**: categories, duration, price, optional per-branch price, add-ons, which employees can perform it, required resources (room, chair, equipment).                                                                                                                          |
| BR-O3 | **Employees**: profile, branch assignment, skills (services they can perform), working hours, shifts, leave, attendance. An employee may or may not have a login.                                                                                                                    |
| BR-O4 | **Appointments**: book one or more services for a customer with one or more employees; walk-ins; statuses (booked → confirmed → checked-in → in-service → completed, plus cancelled / no-show); status history; reschedule; double-booking prevention per employee and per resource. |
| BR-O5 | Calendar views by day/week, by employee and by resource.                                                                                                                                                                                                                             |

## 4. Sales and revenue

| ID    | Requirement                                                                                                                                                       |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-S1 | **POS**: sell services, products, packages, memberships and gift vouchers in one invoice.                                                                         |
| BR-S2 | Invoices are numbered sequentially **per tenant per branch** without gaps once issued.                                                                            |
| BR-S3 | Discounts (line and invoice level, fixed or percentage), taxes and service charges are configurable per tenant and calculated by the API.                         |
| BR-S4 | Payments: cash, card, bank transfer, QR (e.g. LANKAQR), gift voucher, package redemption; split payments; partial payments (advance/deposit for bridal bookings). |
| BR-S5 | Issued invoices are immutable. Corrections are made by voiding (with reason) or by credit notes/refunds.                                                          |
| BR-S6 | Cash drawer / day-end close per branch: expected vs counted cash.                                                                                                 |

## 5. Employee compensation

| ID    | Requirement                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BR-C1 | Commission rules: per service, per category, per employee, fixed or percentage, on service and/or product sales; optional tiered targets.                                                        |
| BR-C2 | Commissions are calculated from paid invoice lines and stored as records so later rule changes do not rewrite history.                                                                           |
| BR-C3 | Payroll: basic salary, commissions, allowances, deductions, advances; payroll periods; approval and lock. Statutory contributions (EPF/ETF in Sri Lanka) are configurable rules, not hard-coded. |

## 6. Packages, memberships, loyalty

| ID    | Requirement                                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------- |
| BR-P1 | Packages bundle a number of sessions of one or more services, with a validity period. Usage is tracked per session. |
| BR-P2 | Memberships give time-bound benefits (discount %, free services) and may renew.                                     |
| BR-P3 | Loyalty points are earned and redeemed through an append-only ledger.                                               |

## 7. Inventory and suppliers

| ID    | Requirement                                                                                                                                                                               |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-I1 | Products are either retail (sold) or consumable (used in services), per branch stock.                                                                                                     |
| BR-I2 | Every stock change is a stock movement record (purchase receipt, sale, consumption, transfer, adjustment). Current stock is derived from movements (with a maintained balance for speed). |
| BR-I3 | Purchase orders to suppliers; partial receipt; batch and expiry tracking for products that need it.                                                                                       |
| BR-I4 | Low-stock alerts per branch.                                                                                                                                                              |

## 8. Finance and reporting

| ID    | Requirement                                                                                                                          |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ |
| BR-F1 | Expenses with categories, branch, attachment (receipt photo).                                                                        |
| BR-F2 | Reports: daily sales, sales by service/employee/branch, payments by method, commissions, stock valuation, expenses, profit and loss. |
| BR-F3 | Reports respect the user's branch access and the tenant's timezone for "day" boundaries.                                             |
| BR-F4 | Data export (CSV/Excel) for reports a user is allowed to see.                                                                        |

## 9. Communication

| ID    | Requirement                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------ |
| BR-N1 | Appointment confirmations and reminders by SMS, WhatsApp and email, in the customer's language, only with consent. |
| BR-N2 | Marketing campaigns to customer segments, respecting opt-outs.                                                     |
| BR-N3 | In-app notifications for staff (new booking, low stock).                                                           |

## 10. Non-functional requirements

| ID    | Requirement                                                                                                                                                                                           |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-1 | **Security**: OWASP ASVS level 2 as the target. See [13-security-guidelines.md](13-security-guidelines.md).                                                                                           |
| NFR-2 | **Isolation**: tenant isolation enforced in the database (RLS), not only in application code.                                                                                                         |
| NFR-3 | **Performance**: front-desk actions (customer search, booking, checkout) respond in < 300 ms p95 at the API for a tenant with 100k customers.                                                         |
| NFR-4 | **Availability**: 99.5% monthly in early production; daily backups with point-in-time recovery (Supabase PITR add-on when revenue justifies it).                                                      |
| NFR-5 | **Responsiveness**: usable on phone (360 px), tablet and desktop. Front desk is optimised for tablet/desktop.                                                                                         |
| NFR-6 | **Connectivity**: tolerate slow mobile networks (small payloads, pagination, optimistic UI where safe). Full offline POS is out of scope until validated: the POS degrades gracefully (G-9, ADR-014). |
| NFR-7 | **Auditability**: financial and access-control changes are traceable to a user and request.                                                                                                           |
| NFR-8 | **Data protection**: comply with Sri Lanka's Personal Data Protection Act No. 9 of 2022 (consent, purpose limitation, access/erasure requests, breach handling).                                      |

## 11. Gaps found in the original brief

These were not in the brief and have been added to the plan. Each is assigned to a phase in the roadmap.

| ID   | Gap                                                                 | Why it matters                                                                                             | Planned in                                                            |
| ---- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| G-1  | **Resources** (rooms, chairs, beds, equipment) as bookable entities | Spas and bridal studios are constrained by rooms, not only staff; double-booking a room is a real failure. | Phase 2                                                               |
| G-2  | **Business hours, holidays and closures** per branch                | Booking availability needs them.                                                                           | Phase 2                                                               |
| G-3  | **Gift vouchers**                                                   | Common salon revenue line; it is a liability until redeemed.                                               | Phase 3                                                               |
| G-4  | **Cash drawer / shift close**                                       | Cash-heavy market; theft and error control.                                                                | Phase 3                                                               |
| G-5  | **Refunds, voids and credit notes**                                 | Required for immutable financial records.                                                                  | Phase 3                                                               |
| G-6  | **Platform support access** (time-boxed, audited impersonation)     | Support needs to see tenant data without becoming a standing backdoor.                                     | Phase 1 (design), Phase 9 (tooling)                                   |
| G-7  | **Customer consent and data-subject requests**                      | PDPA compliance; marketing opt-in.                                                                         | Phase 2 (consent fields), Phase 8 (campaigns)                         |
| G-8  | **Document numbering sequences** (invoice, PO, receipt)             | Gap-free per-branch numbering needs a dedicated, transaction-safe sequence table.                          | Phase 3                                                               |
| G-9  | **Offline/poor-connectivity strategy** for POS                      | Power and network outages happen; decide between "degrade gracefully" and real offline sync.               | Decided: degrade gracefully ([ADR-014](20-architecture-decisions.md)) |
| G-10 | **Tenant onboarding wizard**                                        | Creating a tenant must seed roles, a first branch and settings atomically.                                 | Phase 1                                                               |
| G-11 | **SaaS subscription plans and limits** (branches, users)            | Feature/limit gating affects module design; billing itself is Phase 9.                                     | Design in Phase 1, billing Phase 9                                    |
| G-12 | **Data export and tenant offboarding**                              | Tenants must be able to leave with their data.                                                             | Phase 7                                                               |
| G-13 | **Customer merge/duplicate handling**                               | Phone-based lookup creates duplicates.                                                                     | Phase 2                                                               |
| G-14 | **Tips/gratuities**                                                 | Distinct from commission; goes to employee, not revenue.                                                   | Phase 3/4                                                             |
| G-15 | **Waitlist**                                                        | Fully booked days are common for bridal and festival seasons.                                              | Phase 9                                                               |

## 12. Business rules that shape the data model

- Monetary values are stored as `NUMERIC(14,2)` amounts plus the tenant's currency code; never as floats. Rates use `NUMERIC(7,4)`.
- Prices, tax rates and commission rates are **copied onto** invoice lines and commission records at the time of sale. Later changes to the catalogue never change history.
- "Today" is computed in the **branch timezone** (falling back to the tenant timezone), not the server's.
- Soft deletion is used for master data that history refers to (customers, employees, services, products, branches). Financial and ledger records are never deleted.
- Phone numbers are stored in E.164 format (`+94771234567`); display formatting is a UI concern.
