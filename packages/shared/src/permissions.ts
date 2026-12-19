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
] as const satisfies readonly PermissionDefinition[];

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]['key'];

export const PERMISSION_KEY_PATTERN = /^[a-z][a-z-]*(\.[a-z][a-z-]*)+$/;

const permissionKeys: ReadonlySet<string> = new Set(PERMISSION_CATALOG.map((p) => p.key));

export function isPermissionKey(value: string): value is PermissionKey {
  return permissionKeys.has(value);
}
