import { describe, expect, it } from 'vitest';
import { PERMISSION_CATALOG, PERMISSION_KEY_PATTERN, isPermissionKey } from './permissions.js';

describe('permission catalog', () => {
  it('has unique keys', () => {
    const keys = PERMISSION_CATALOG.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('uses the documented key format', () => {
    for (const { key } of PERMISSION_CATALOG) {
      expect(key, key).toMatch(PERMISSION_KEY_PATTERN);
    }
  });

  it('namespaces platform permissions under "platform."', () => {
    for (const { key, scope } of PERMISSION_CATALOG) {
      expect(key.startsWith('platform.'), key).toBe(scope === 'PLATFORM');
    }
  });

  it('recognises catalog keys only', () => {
    expect(isPermissionKey('branches.view')).toBe(true);
    expect(isPermissionKey('branches.delete-everything')).toBe(false);
  });
});
