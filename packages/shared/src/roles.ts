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
    ],
    allBranchesByDefault: true,
  },
  {
    key: 'branch-manager',
    name: 'Branch Manager',
    description: 'Manages the staff and operations of assigned branches.',
    permissions: ['dashboard.view', 'branches.view', 'users.view', 'roles.view', 'settings.view'],
    allBranchesByDefault: false,
  },
  {
    key: 'receptionist',
    name: 'Receptionist',
    description: 'Front desk: bookings, check-in and billing at assigned branches.',
    permissions: ['dashboard.view', 'branches.view'],
    allBranchesByDefault: false,
  },
  {
    key: 'beautician',
    name: 'Beautician / Stylist',
    description: 'Sees own schedule and own performance.',
    permissions: ['dashboard.view'],
    allBranchesByDefault: false,
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Financial records and reports.',
    permissions: ['dashboard.view', 'branches.view', 'settings.view', 'audit-logs.view'],
    allBranchesByDefault: true,
  },
  {
    key: 'inventory-manager',
    name: 'Inventory Manager',
    description: 'Products, stock and suppliers.',
    permissions: ['dashboard.view', 'branches.view'],
    allBranchesByDefault: false,
  },
] as const satisfies readonly SystemRoleDefinition[];

export type SystemTenantRoleKey = (typeof SYSTEM_TENANT_ROLES)[number]['key'];
