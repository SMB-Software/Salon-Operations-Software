import { describe, expect, it } from 'vitest';
import { PERMISSION_CATALOG } from './permissions.js';
import { PLATFORM_ROLE_PERMISSIONS, SYSTEM_TENANT_ROLES } from './roles.js';

const scopeOf = new Map(PERMISSION_CATALOG.map((p) => [p.key as string, p.scope]));

describe('role definitions', () => {
  it('has unique tenant role keys', () => {
    const keys = SYSTEM_TENANT_ROLES.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('grants tenant roles only TENANT-scope permissions', () => {
    for (const role of SYSTEM_TENANT_ROLES) {
      if (role.permissions === 'ALL') continue;
      for (const key of role.permissions) {
        expect(scopeOf.get(key), `${role.key} → ${key}`).toBe('TENANT');
      }
    }
  });

  it('grants platform roles only PLATFORM-scope permissions', () => {
    for (const [role, keys] of Object.entries(PLATFORM_ROLE_PERMISSIONS)) {
      for (const key of keys) {
        expect(scopeOf.get(key), `${role} → ${key}`).toBe('PLATFORM');
      }
    }
  });

  it('gives the business owner every tenant permission', () => {
    const owner = SYSTEM_TENANT_ROLES.find((r) => r.key === 'business-owner');
    expect(owner?.permissions).toBe('ALL');
  });
});
