import { PERMISSION_CATALOG, type PermissionInfo } from '@salon/shared';

/** Every TENANT-scope permission key in the catalog, in catalog order. */
export const TENANT_PERMISSION_KEYS: readonly string[] = PERMISSION_CATALOG.filter(
  (p) => p.scope === 'TENANT',
).map((p) => p.key);

const tenantKeys = new Set(TENANT_PERMISSION_KEYS);

export const isTenantPermission = (key: string): boolean => tenantKeys.has(key);

/** "branches.view" → "branches"; "platform.tenants.view" → "platform.tenants". */
export const permissionGroup = (key: string): string => key.slice(0, key.lastIndexOf('.'));

export const TENANT_PERMISSIONS: PermissionInfo[] = PERMISSION_CATALOG.filter(
  (p) => p.scope === 'TENANT',
).map((p) => ({ key: p.key, description: p.description, group: permissionGroup(p.key) }));

/** Keys in catalog order (stable output for responses and audit diffs). */
export const sortPermissionKeys = (keys: Iterable<string>): string[] => {
  const set = new Set(keys);
  return TENANT_PERMISSION_KEYS.filter((k) => set.has(k));
};
