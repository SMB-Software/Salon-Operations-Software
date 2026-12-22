import type { PermissionKey } from './permissions.js';

/**
 * Role definitions.
 *
 * Platform roles are fixed in code and stored as `users.platform_role`.
 * Tenant roles are *data*: when a tenant is created, every definition in
 * SYSTEM_TENANT_ROLES is copied into that tenant's `roles` table with
 * `is_system = true`. Tenants may then rename them, change their permissions,
 * or add custom roles. System roles cannot be deleted, and the business-owner
 * role always keeps every tenant permission.
 *
 * See docs/08-authentication-authorization.md.
 */

export const PLATFORM_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;
export type PlatformRoleKey = (typeof PLATFORM_ROLES)[number];

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRoleKey, readonly PermissionKey[]> = {
  SUPER_ADMIN: ['platform.tenants.view', 'platform.tenants.manage', 'platform.admins.manage'],
  PLATFORM_ADMIN: ['platform.tenants.view', 'platform.tenants.manage'],
};

export interface SystemRoleDefinition {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  /** `'ALL'` = every TENANT-scope permission in the catalog, now and in future. */
  readonly permissions: 'ALL' | readonly PermissionKey[];
  /** Whether new members with this role get access to all branches by default. */
  readonly allBranchesByDefault: boolean;
}

/**
 * Phase 2 front-desk work: clients, bookings, check-in and the staff clock.
 * Shared by the roles that run the day at a branch.
 */
const FRONT_DESK = [
  'customers.view',
  'customers.manage',
  'employees.view',
  'attendance.record',
  'services.view',
  'appointments.view',
  'appointments.view-own',
  'appointments.create',
  'appointments.update',
  'appointments.cancel',
] as const satisfies readonly PermissionKey[];

/** Phase 3 checkout at the front desk: bill, take payments, run the cash drawer. */
const CHECKOUT = [
  'sales.view',
  'sales.create',
  'cash-drawer.manage',
] as const satisfies readonly PermissionKey[];

/** Phase 3 corrections and figures, for managers: discounts, voids, refunds, reports. */
const SALES_CONTROL = [
  'sales.discount',
  'sales.void',
  'sales.refund',
  'reports.view',
] as const satisfies readonly PermissionKey[];

/**
 * Phase 4: every member may see their own commissions and payslips. It only
 * shows anything when the login is linked to a staff profile.
 */
const OWN_PAY = [
  'commissions.view-own',
  'payroll.view-own',
] as const satisfies readonly PermissionKey[];

/**
 * Phase 5: what a client holds (packages, memberships, points), read at the
 * front desk and by managers. Changing the catalogue and the programme, and
 * correcting a client's holdings by hand, stays with administrators.
 */
const CLIENT_BENEFITS = [
  'packages.view',
  'memberships.view',
  'loyalty.view',
] as const satisfies readonly PermissionKey[];

/**
 * Phase 6: stock at a branch. Managers count and write off stock, move it
 * between branches, order from suppliers and take deliveries in.
 */
const STOCK_CONTROL = [
  'inventory.view',
  'inventory.adjust',
  'inventory.transfer',
  'purchase-orders.manage',
  'purchase-orders.receive',
  'suppliers.view',
] as const satisfies readonly PermissionKey[];

/** Phase 6: the catalogue, recipes, stock policy and suppliers themselves. */
const STOCK_SETUP = [
  'inventory.manage',
  'suppliers.manage',
] as const satisfies readonly PermissionKey[];

/**
 * Phase 7: running costs (rent, utilities, petty cash) with their receipts,
 * recorded by whoever pays them at a branch, and the reports a user can see
 * as files.
 */
const EXPENSES = [
  'expenses.view',
  'expenses.manage',
  'reports.export',
] as const satisfies readonly PermissionKey[];

/**
 * Phase 7: profit and loss, staff costs and stock valuation. They show
 * payroll and margins, so they stay with administrators and accountants. A
 * full copy of the business's data (`data.export`) is the owner's alone.
 */
const FINANCIAL_REPORTS = ['reports.financial.view'] as const satisfies readonly PermissionKey[];

/**
 * Phase 8: whether a client's confirmation or reminder went out, read at the
 * front desk. Settings, templates and resending stay with administrators.
 */
const MESSAGE_LOG = ['notifications.view'] as const satisfies readonly PermissionKey[];

/** Phase 8: message settings and templates, segments and campaigns. */
const MESSAGING_SETUP = [
  'notifications.manage',
  'marketing.view',
  'marketing.manage',
] as const satisfies readonly PermissionKey[];

/**
 * Phase 9: the public booking page and its deposits. What clients may book
 * and what they pay up front is the business's call, so it stays with
 * administrators. Bookings made online, the waitlist and deposits at the
 * till need nothing new: the front desk's appointment and sales permissions.
 */
const ONLINE_BOOKING_SETUP = ['online-booking.manage'] as const satisfies readonly PermissionKey[];

export const SYSTEM_TENANT_ROLES = [
  {
    key: 'business-owner',
    name: 'Business Owner',
    description: 'Full control of the business, its settings and its data.',
    permissions: 'ALL',
    allBranchesByDefault: true,
  },
  {
    key: 'business-admin',
    name: 'Business Administrator',
    description: 'Runs day-to-day administration across all branches.',
    permissions: [
      'dashboard.view',
      'branches.view',
      'branches.manage',
      'users.view',
      'users.manage',
      'roles.view',
      'settings.view',
      'settings.manage',
      'audit-logs.view',
      ...FRONT_DESK,
      'customers.merge',
      'employees.manage',
      'services.manage',
      ...CHECKOUT,
      ...SALES_CONTROL,
      // Phase 4: runs compensation; approving and locking payroll stays with the owner.
      'commissions.view',
      'commissions.manage',
      'payroll.view',
      'payroll.manage',
      ...OWN_PAY,
      ...CLIENT_BENEFITS,
      'packages.manage',
      'memberships.manage',
      'loyalty.manage',
      ...STOCK_CONTROL,
      ...STOCK_SETUP,
      ...EXPENSES,
      ...FINANCIAL_REPORTS,
      ...MESSAGE_LOG,
      ...MESSAGING_SETUP,
      ...ONLINE_BOOKING_SETUP,
    ],
    allBranchesByDefault: true,
  },
  {
    key: 'branch-manager',
    name: 'Branch Manager',
    description: 'Manages the staff and operations of assigned branches.',
    permissions: [
      'dashboard.view',
      'branches.view',
      'users.view',
      'roles.view',
      'settings.view',
      ...FRONT_DESK,
      'customers.merge',
      'employees.manage',
      ...CHECKOUT,
      ...SALES_CONTROL,
      'commissions.view',
      ...OWN_PAY,
      ...CLIENT_BENEFITS,
      ...STOCK_CONTROL,
      ...EXPENSES,
      // Phase 8: sees messages and campaigns; changing them stays with administrators.
      ...MESSAGE_LOG,
      'marketing.view',
    ],
    allBranchesByDefault: false,
  },
  {
    key: 'receptionist',
    name: 'Receptionist',
    description: 'Front desk: bookings, check-in and billing at assigned branches.',
    permissions: [
      'dashboard.view',
      'branches.view',
      ...FRONT_DESK,
      ...CHECKOUT,
      ...OWN_PAY,
      ...CLIENT_BENEFITS,
      ...MESSAGE_LOG,
    ],
    allBranchesByDefault: false,
  },
  {
    key: 'beautician',
    name: 'Beautician / Stylist',
    description: 'Sees own schedule and own performance.',
    permissions: ['dashboard.view', 'services.view', 'appointments.view-own', ...OWN_PAY],
    allBranchesByDefault: false,
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Financial records and reports.',
    permissions: [
      'dashboard.view',
      'branches.view',
      'settings.view',
      'audit-logs.view',
      'customers.view',
      'employees.view',
      'services.view',
      'appointments.view',
      'sales.view',
      'reports.view',
      // Phase 4: prepares payroll; the owner approves and locks it.
      'commissions.view',
      'payroll.view',
      'payroll.manage',
      ...OWN_PAY,
      ...CLIENT_BENEFITS,
      // Phase 6: stock on hand and its value, and who it is bought from.
      'inventory.view',
      'suppliers.view',
      // Phase 7: records expenses and reads the financial reports.
      ...EXPENSES,
      ...FINANCIAL_REPORTS,
    ],
    allBranchesByDefault: true,
  },
  {
    key: 'inventory-manager',
    name: 'Inventory Manager',
    description: 'Products, stock and suppliers.',
    permissions: [
      'dashboard.view',
      'branches.view',
      'services.view',
      ...OWN_PAY,
      ...STOCK_CONTROL,
      ...STOCK_SETUP,
    ],
    allBranchesByDefault: false,
  },
] as const satisfies readonly SystemRoleDefinition[];

export type SystemTenantRoleKey = (typeof SYSTEM_TENANT_ROLES)[number]['key'];
