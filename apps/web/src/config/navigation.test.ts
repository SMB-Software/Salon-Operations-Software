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

  it('lists only unrestricted items while the session loads', () => {
    const items = visibleNavigation(null).flatMap((g) => g.items);
    expect(items.every((i) => !i.permission)).toBe(true);
    expect(items.map((i) => i.href)).toContain('/dashboard');
  });

  it('shows the platform section to platform staff only', () => {
    const titles = (perms: string[]) => visibleNavigation(new Set(perms)).map((g) => g.title);
    expect(titles(['settings.view'])).not.toContain('Platform');
    expect(titles(['platform.tenants.view'])).toContain('Platform');
  });

  it('marks Phase 0–8 modules as available', () => {
    const available = navigation.flatMap((g) => g.items).filter(isAvailable);
    expect(available.map((i) => i.href)).toEqual([
      '/dashboard',
      '/appointments',
      '/customers',
      '/pos',
      '/sales',
      '/messages',
      '/services',
      '/employees',
      '/commissions',
      '/payroll',
      '/packages',
      '/inventory',
      '/expenses',
      '/reports',
      '/marketing',
      '/settings',
      '/platform/tenants',
    ]);
  });

  it('shows Appointments with either appointment permission', () => {
    const hrefs = (perms: string[]) =>
      visibleNavigation(new Set(perms)).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(['appointments.view-own'])).toContain('/appointments');
    expect(hrefs(['appointments.view'])).toContain('/appointments');
    expect(hrefs(['appointments.view-own'])).not.toContain('/customers');
  });

  it('shows Commissions and Payroll to staff with the own-view permissions', () => {
    const hrefs = (perms: string[]) =>
      visibleNavigation(new Set(perms)).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(['commissions.view-own', 'payroll.view-own'])).toEqual(
      expect.arrayContaining(['/commissions', '/payroll']),
    );
    expect(hrefs(['sales.view'])).not.toContain('/payroll');
  });

  it('shows Packages & loyalty with any of its view permissions', () => {
    const hrefs = (perms: string[]) =>
      visibleNavigation(new Set(perms)).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(['packages.view'])).toContain('/packages');
    expect(hrefs(['memberships.view'])).toContain('/packages');
    expect(hrefs(['loyalty.view'])).toContain('/packages');
    expect(hrefs(['sales.create'])).not.toContain('/packages');
  });

  it('shows Inventory to stock roles, not to the till', () => {
    const hrefs = (perms: string[]) =>
      visibleNavigation(new Set(perms)).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(['inventory.view'])).toContain('/inventory');
    expect(hrefs(['purchase-orders.receive'])).toContain('/inventory');
    expect(hrefs(['suppliers.view'])).toContain('/inventory');
    expect(hrefs(['sales.create'])).not.toContain('/inventory');
  });

  it('shows Expenses and Reports to finance roles, Reports for stock value too', () => {
    const hrefs = (perms: string[]) =>
      visibleNavigation(new Set(perms)).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(['expenses.view'])).toContain('/expenses');
    expect(hrefs(['reports.financial.view'])).toContain('/reports');
    expect(hrefs(['inventory.view'])).toContain('/reports');
    expect(hrefs(['sales.create'])).not.toEqual(expect.arrayContaining(['/expenses']));
    expect(hrefs(['sales.create'])).not.toContain('/reports');
  });

  it('shows Messages to whoever reads the message log, Marketing to the marketing team', () => {
    const hrefs = (perms: string[]) =>
      visibleNavigation(new Set(perms)).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(['notifications.view'])).toContain('/messages');
    expect(hrefs(['notifications.view'])).not.toContain('/marketing');
    expect(hrefs(['marketing.view'])).toContain('/marketing');
    expect(hrefs(['sales.create'])).not.toEqual(expect.arrayContaining(['/messages']));
  });

  it('has a message for every item and group', async () => {
    const { default: messages } = await import('@/i18n/messages/en-LK.json');
    for (const group of navigation) {
      expect(messages.nav.groups).toHaveProperty(group.key);
      for (const item of group.items) expect(messages.nav).toHaveProperty(item.key);
    }
  });

  it('uses unique routes', () => {
    const hrefs = navigation.flatMap((g) => g.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
