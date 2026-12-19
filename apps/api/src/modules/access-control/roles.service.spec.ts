import { roleKeyFromName } from './roles.service.js';
import { RoleAssignmentsService } from './role-assignments.service.js';
import {
  TENANT_PERMISSION_KEYS,
  permissionGroup,
  sortPermissionKeys,
} from './tenant-permissions.js';

describe('roleKeyFromName', () => {
  it.each([
    ['Front Desk Lead', 'front-desk-lead'],
    ['  Senior   Stylist!! ', 'senior-stylist'],
    ['Café Manager', 'cafe-manager'],
    ['2nd Shift', 'role-2nd-shift'],
    ['පිළිගැනීමේ නිලධාරී', 'role'],
  ])('%s → %s', (name, key) => {
    const result = roleKeyFromName(name);
    expect(result).toBe(key);
    expect(result).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it('never ends with a dash after truncation', () => {
    expect(roleKeyFromName(`${'a'.repeat(39)} b`)).toMatch(/[a-z0-9]$/);
  });
});

describe('tenant permission helpers', () => {
  it('groups by resource', () => {
    expect(permissionGroup('branches.view')).toBe('branches');
    expect(permissionGroup('audit-logs.view')).toBe('audit-logs');
  });

  it('sorts keys in catalog order and drops duplicates', () => {
    expect(sortPermissionKeys(['users.view', 'dashboard.view', 'users.view'])).toEqual([
      'dashboard.view',
      'users.view',
    ]);
  });

  it('contains no platform permissions', () => {
    expect(TENANT_PERMISSION_KEYS.some((k) => k.startsWith('platform.'))).toBe(false);
  });
});

describe('RoleAssignmentsService.assertCanGrant', () => {
  const service = new RoleAssignmentsService();

  it('allows granting held permissions', () => {
    expect(() =>
      service.assertCanGrant(new Set(['users.view', 'users.manage']), ['users.view']),
    ).not.toThrow();
  });

  it('blocks escalation to permissions the actor lacks', () => {
    expect(() => service.assertCanGrant(new Set(['users.manage']), ['roles.manage'])).toThrow(
      /permissions that you hold/,
    );
  });
});
