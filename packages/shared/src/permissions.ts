/**
 * Permission catalog — the single source of truth for permission keys.
 *
 * The API seeds the `permissions` table from this list and checks keys with
 * `@RequirePermissions()`. The web app uses the same keys to decide what to
 * show in navigation. Permissions are code-defined (a permission is only
 * meaningful if code checks it); *roles* are data and tenant-configurable.
 *
 * Key format: `<resource>.<action>`; resources may be namespaced
 * (`platform.tenants.manage`). Lowercase, kebab-case segments.
 *
 * Only permissions for modules that exist (or are being built in the current
 * phase) belong here. Add keys alongside the module that checks them.
 */

export type PermissionScope = 'PLATFORM' | 'TENANT';

export interface PermissionDefinition {
  readonly key: string;
  readonly scope: PermissionScope;
  readonly description: string;
}

export const PERMISSION_CATALOG = [
  // Platform scope — granted only through platform roles (no tenant).
  {
    key: 'platform.tenants.view',
    scope: 'PLATFORM',
    description: 'View all tenants on the platform',
  },
  {
    key: 'platform.tenants.manage',
    scope: 'PLATFORM',
    description: 'Create, suspend and configure tenants',
  },
  {
    key: 'platform.admins.manage',
    scope: 'PLATFORM',
    description: 'Grant and revoke platform administrator access',
  },

  // Tenant scope — Phase 1 core platform.
  { key: 'dashboard.view', scope: 'TENANT', description: 'View the business dashboard' },
  { key: 'branches.view', scope: 'TENANT', description: 'View branches' },
  { key: 'branches.manage', scope: 'TENANT', description: 'Create, update and close branches' },
  { key: 'users.view', scope: 'TENANT', description: 'View staff user accounts' },
  {
    key: 'users.manage',
    scope: 'TENANT',
    description: 'Invite, suspend and assign roles to staff users',
  },
  { key: 'roles.view', scope: 'TENANT', description: 'View roles and their permissions' },
  { key: 'roles.manage', scope: 'TENANT', description: 'Create and edit custom roles' },
  { key: 'settings.view', scope: 'TENANT', description: 'View business settings' },
  { key: 'settings.manage', scope: 'TENANT', description: 'Change business settings' },
  { key: 'audit-logs.view', scope: 'TENANT', description: 'View the audit log' },

  // Tenant scope — Phase 2 core salon operations.
  { key: 'customers.view', scope: 'TENANT', description: 'View clients, their notes and history' },
  {
    key: 'customers.manage',
    scope: 'TENANT',
    description: 'Add and edit clients, notes and marketing consent',
  },
  { key: 'customers.merge', scope: 'TENANT', description: 'Merge duplicate client profiles' },
  { key: 'employees.view', scope: 'TENANT', description: 'View staff profiles and rosters' },
  {
    key: 'employees.manage',
    scope: 'TENANT',
    description: 'Manage staff profiles, skills, rosters and leave',
  },
  { key: 'attendance.record', scope: 'TENANT', description: 'Clock staff in and out' },
  {
    key: 'services.view',
    scope: 'TENANT',
    description: 'View the service catalogue and resources',
  },
  {
    key: 'services.manage',
    scope: 'TENANT',
    description: 'Manage services, prices, add-ons and resources',
  },
  {
    key: 'appointments.view',
    scope: 'TENANT',
    description: 'View every appointment at accessible branches',
  },
  {
    key: 'appointments.view-own',
    scope: 'TENANT',
    description: 'View appointments you perform (staff with a login)',
  },
  { key: 'appointments.create', scope: 'TENANT', description: 'Book appointments and walk-ins' },
  {
    key: 'appointments.update',
    scope: 'TENANT',
    description: 'Reschedule, edit, check in and complete appointments',
  },
  {
    key: 'appointments.cancel',
    scope: 'TENANT',
    description: 'Cancel appointments and mark no-shows',
  },

  // Tenant scope — Phase 3 sales and revenue.
  {
    key: 'sales.view',
    scope: 'TENANT',
    description: 'View invoices, payments, refunds, gift vouchers and cash drawer sessions',
  },
  {
    key: 'sales.create',
    scope: 'TENANT',
    description: 'Check clients out: issue invoices, take payments, sell gift vouchers',
  },
  { key: 'sales.discount', scope: 'TENANT', description: 'Give discounts at checkout' },
  {
    key: 'sales.void',
    scope: 'TENANT',
    description: 'Void invoices (their payments are reversed)',
  },
  { key: 'sales.refund', scope: 'TENANT', description: 'Refund paid invoices (credit notes)' },
  {
    key: 'cash-drawer.manage',
    scope: 'TENANT',
    description: 'Open and close the cash drawer, record pay-ins and pay-outs',
  },
  { key: 'reports.view', scope: 'TENANT', description: 'View sales reports' },

  // Tenant scope — Phase 4 employee compensation.
  {
    key: 'commissions.view',
    scope: 'TENANT',
    description: 'View the commissions and tips of staff at accessible branches, and the rules',
  },
  {
    key: 'commissions.view-own',
    scope: 'TENANT',
    description: 'View your own commissions and tips (staff with a login)',
  },
  {
    key: 'commissions.manage',
    scope: 'TENANT',
    description: 'Create and change commission rules, record commission adjustments',
  },
  {
    key: 'payroll.view',
    scope: 'TENANT',
    description: 'View payroll runs, payslips, salary structures and advances',
  },
  {
    key: 'payroll.view-own',
    scope: 'TENANT',
    description: 'View your own payslips (staff with a login)',
  },
  {
    key: 'payroll.manage',
    scope: 'TENANT',
    description:
      'Prepare payroll: salary structures, statutory contributions, advances, draft runs',
  },
  {
    key: 'payroll.approve',
    scope: 'TENANT',
    description: 'Approve, reopen and lock payroll runs',
  },

  // Tenant scope — Phase 5 packages, memberships, loyalty.
  {
    key: 'packages.view',
    scope: 'TENANT',
    description: 'View the package catalogue and the packages clients hold, with their sessions',
  },
  {
    key: 'packages.manage',
    scope: 'TENANT',
    description: "Create and change packages; extend or cancel a client's package",
  },
  {
    key: 'memberships.view',
    scope: 'TENANT',
    description: 'View membership plans and the memberships clients hold',
  },
  {
    key: 'memberships.manage',
    scope: 'TENANT',
    description: "Create and change membership plans; cancel a client's membership",
  },
  {
    key: 'loyalty.view',
    scope: 'TENANT',
    description: "View the loyalty programme and clients' points",
  },
  {
    key: 'loyalty.manage',
    scope: 'TENANT',
    description: "Set up the loyalty programme and adjust clients' points by hand",
  },

  // Tenant scope — Phase 6 inventory and suppliers.
  {
    key: 'inventory.view',
    scope: 'TENANT',
    description:
      'View products, stock levels and movements, purchase orders, receipts and transfers',
  },
  {
    key: 'inventory.manage',
    scope: 'TENANT',
    description:
      'Manage products and categories, service recipes, reorder levels and the stock policy',
  },
  {
    key: 'inventory.adjust',
    scope: 'TENANT',
    description: 'Adjust stock: counts, damage, expiry and other write-offs',
  },
  {
    key: 'inventory.transfer',
    scope: 'TENANT',
    description: 'Send stock to another branch and receive transfers',
  },
  {
    key: 'purchase-orders.manage',
    scope: 'TENANT',
    description: 'Create, send, close and cancel purchase orders',
  },
  {
    key: 'purchase-orders.receive',
    scope: 'TENANT',
    description: 'Receive deliveries into stock (goods receipts)',
  },
  { key: 'suppliers.view', scope: 'TENANT', description: 'View suppliers' },
  { key: 'suppliers.manage', scope: 'TENANT', description: 'Add and change suppliers' },

  // Tenant scope — Phase 7 finance and analytics.
  {
    key: 'expenses.view',
    scope: 'TENANT',
    description: 'View expenses and their receipts at accessible branches',
  },
  {
    key: 'expenses.manage',
    scope: 'TENANT',
    description: 'Record, change and void expenses, attach receipts, manage expense categories',
  },
  {
    key: 'reports.financial.view',
    scope: 'TENANT',
    description: 'View profit and loss, staff costs, stock valuation and expense reports',
  },
  {
    key: 'reports.export',
    scope: 'TENANT',
    description: 'Download the reports you can see as CSV or Excel files',
  },
  {
    key: 'data.export',
    scope: 'TENANT',
    description: "Download a complete copy of the business's data",
  },

  // Tenant scope — Phase 8 automation and integrations.
  {
    key: 'notifications.view',
    scope: 'TENANT',
    description: 'View the messages sent to clients and whether they were delivered',
  },
  {
    key: 'notifications.manage',
    scope: 'TENANT',
    description: 'Change message settings and templates, resend failed messages',
  },
  { key: 'marketing.view', scope: 'TENANT', description: 'View client segments and campaigns' },
  {
    key: 'marketing.manage',
    scope: 'TENANT',
    description: 'Create client segments and campaigns; send, schedule and cancel campaigns',
  },

  // Tenant scope — Phase 9 online booking (the waitlist uses the appointments
  // permissions; online deposits are seen with sales.view, refunded with sales.refund).
  {
    key: 'online-booking.manage',
    scope: 'TENANT',
    description:
      'Turn online booking on or off and set its rules: services offered, booking window, deposits',
  },
] as const satisfies readonly PermissionDefinition[];

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]['key'];

export const PERMISSION_KEY_PATTERN = /^[a-z][a-z-]*(\.[a-z][a-z-]*)+$/;

const permissionKeys: ReadonlySet<string> = new Set(PERMISSION_CATALOG.map((p) => p.key));

export function isPermissionKey(value: string): value is PermissionKey {
  return permissionKeys.has(value);
}
