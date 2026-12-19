import { describe, expect, it } from 'vitest';
import { isAvailable, navigation, visibleNavigation } from './navigation';

describe('navigation', () => {
  it('hides items the user lacks permission for', () => {
    const groups = visibleNavigation(new Set(['dashboard.view']));
    const titles = groups.flatMap((g) => g.items.map((i) => i.title));
    expect(titles).not.toContain('Settings');
    expect(titles).toContain('Dashboard');
  });

  it('drops groups that end up empty', () => {
    const groups = visibleNavigation(new Set());
    expect(groups.find((g) => g.title === 'Administration')).toBeUndefined();
  });

  it('lists everything when there is no session yet', () => {
    const total = navigation.reduce((n, g) => n + g.items.length, 0);
    expect(visibleNavigation(null).reduce((n, g) => n + g.items.length, 0)).toBe(total);
  });

  it('only marks Phase 0 modules as available', () => {
    const available = navigation.flatMap((g) => g.items).filter(isAvailable);
    expect(available.map((i) => i.href)).toEqual(['/dashboard']);
  });

  it('uses unique routes', () => {
    const hrefs = navigation.flatMap((g) => g.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
