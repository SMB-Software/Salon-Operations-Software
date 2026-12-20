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

describe('Phase 2 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };

  it('lists each permission once per role', () => {
    for (const role of SYSTEM_TENANT_ROLES) {
      if (role.permissions === 'ALL') continue;
      expect(new Set(role.permissions).size, role.key).toBe(role.permissions.length);
    }
  });

  it('lets the front desk book, but not change the catalogue', () => {
    expect(grants('receptionist')).toEqual(
      expect.arrayContaining(['customers.manage', 'appointments.create', 'appointments.cancel']),
    );
    expect(grants('receptionist')).not.toContain('services.manage');
    expect(grants('receptionist')).not.toContain('customers.merge');
  });

  it('shows beauticians only their own appointments', () => {
    expect(grants('beautician')).toContain('appointments.view-own');
    expect(grants('beautician')).not.toContain('appointments.view');
    expect(grants('beautician')).not.toContain('customers.view');
  });
});
