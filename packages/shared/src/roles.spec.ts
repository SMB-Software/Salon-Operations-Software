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

describe('Phase 3 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };

  it('lets the front desk check out and run the drawer, but not void or refund', () => {
    expect(grants('receptionist')).toEqual(
      expect.arrayContaining(['sales.view', 'sales.create', 'cash-drawer.manage']),
    );
    for (const key of ['sales.discount', 'sales.void', 'sales.refund', 'reports.view']) {
      expect(grants('receptionist')).not.toContain(key);
    }
  });

  it('gives managers the corrections and the reports', () => {
    for (const role of ['business-admin', 'branch-manager']) {
      expect(grants(role)).toEqual(
        expect.arrayContaining(['sales.discount', 'sales.void', 'sales.refund', 'reports.view']),
      );
    }
  });

  it('lets accountants read sales but not sell', () => {
    expect(grants('accountant')).toEqual(expect.arrayContaining(['sales.view', 'reports.view']));
    expect(grants('accountant')).not.toContain('sales.create');
    expect(grants('beautician').some((k) => k.startsWith('sales.'))).toBe(false);
  });
});

describe('Phase 4 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };

  it('lets every member see their own commissions and payslips', () => {
    for (const role of SYSTEM_TENANT_ROLES) {
      if (role.permissions === 'ALL') continue;
      expect(role.permissions, role.key).toEqual(
        expect.arrayContaining(['commissions.view-own', 'payroll.view-own']),
      );
    }
  });

  it('shows beauticians only their own pay', () => {
    expect(grants('beautician')).not.toContain('commissions.view');
    expect(grants('beautician')).not.toContain('payroll.view');
  });

  it('lets the accountant prepare payroll but leaves approval to the owner', () => {
    expect(grants('accountant')).toEqual(
      expect.arrayContaining(['payroll.view', 'payroll.manage', 'commissions.view']),
    );
    for (const role of SYSTEM_TENANT_ROLES) {
      if (role.permissions === 'ALL') continue;
      expect(role.permissions, role.key).not.toContain('payroll.approve');
    }
  });

  it('lets administrators manage commission rules; managers only read them', () => {
    expect(grants('business-admin')).toContain('commissions.manage');
    expect(grants('branch-manager')).toContain('commissions.view');
    expect(grants('branch-manager')).not.toContain('commissions.manage');
    expect(grants('receptionist')).not.toContain('commissions.view');
  });
});

describe('Phase 5 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };
  const VIEW = ['packages.view', 'memberships.view', 'loyalty.view'];
  const MANAGE = ['packages.manage', 'memberships.manage', 'loyalty.manage'];

  it('shows what clients hold at the front desk and to managers and accountants', () => {
    for (const role of ['business-admin', 'branch-manager', 'receptionist', 'accountant']) {
      expect(grants(role), role).toEqual(expect.arrayContaining(VIEW));
    }
  });

  it('leaves the catalogue, the programme and corrections to administrators', () => {
    expect(grants('business-admin')).toEqual(expect.arrayContaining(MANAGE));
    for (const role of ['branch-manager', 'receptionist', 'accountant', 'beautician']) {
      for (const key of MANAGE) expect(grants(role), role).not.toContain(key);
    }
  });

  it('shows beauticians no client benefits', () => {
    for (const key of [...VIEW, ...MANAGE]) expect(grants('beautician')).not.toContain(key);
  });
});

describe('Phase 6 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };
  const CONTROL = [
    'inventory.view',
    'inventory.adjust',
    'inventory.transfer',
    'purchase-orders.manage',
    'purchase-orders.receive',
    'suppliers.view',
  ];
  const SETUP = ['inventory.manage', 'suppliers.manage'];

  it('gives the inventory manager the whole stock area, and nothing of sales', () => {
    expect(grants('inventory-manager')).toEqual(expect.arrayContaining([...CONTROL, ...SETUP]));
    for (const key of ['sales.create', 'sales.view', 'customers.view']) {
      expect(grants('inventory-manager')).not.toContain(key);
    }
  });

  it('lets branch managers run stock at their branches, but not change the catalogue', () => {
    expect(grants('branch-manager')).toEqual(expect.arrayContaining(CONTROL));
    for (const key of SETUP) expect(grants('branch-manager')).not.toContain(key);
  });

  it('shows accountants stock and suppliers, read-only', () => {
    expect(grants('accountant')).toEqual(
      expect.arrayContaining(['inventory.view', 'suppliers.view']),
    );
    for (const key of [...CONTROL.slice(1).filter((k) => k !== 'suppliers.view'), ...SETUP]) {
      expect(grants('accountant')).not.toContain(key);
    }
  });

  it('keeps stock away from the front desk and beauticians (the till sells with sales.create)', () => {
    for (const role of ['receptionist', 'beautician']) {
      for (const key of [...CONTROL, ...SETUP]) expect(grants(role), role).not.toContain(key);
    }
  });
});

describe('Phase 7 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };
  const EXPENSES = ['expenses.view', 'expenses.manage', 'reports.export'];

  it('lets administrators, branch managers and accountants record expenses and export reports', () => {
    for (const role of ['business-admin', 'branch-manager', 'accountant']) {
      expect(grants(role), role).toEqual(expect.arrayContaining(EXPENSES));
    }
  });

  it('shows profit and loss and staff costs only to administrators and accountants', () => {
    for (const role of ['business-admin', 'accountant']) {
      expect(grants(role), role).toContain('reports.financial.view');
    }
    for (const role of ['branch-manager', 'receptionist', 'beautician', 'inventory-manager']) {
      expect(grants(role), role).not.toContain('reports.financial.view');
    }
  });

  it('keeps expenses away from the front desk, beauticians and stores', () => {
    for (const role of ['receptionist', 'beautician', 'inventory-manager']) {
      for (const key of EXPENSES) expect(grants(role), role).not.toContain(key);
    }
  });

  it('leaves the full data export to the business owner', () => {
    for (const role of SYSTEM_TENANT_ROLES) {
      if (role.permissions === 'ALL') continue;
      expect(role.permissions, role.key).not.toContain('data.export');
    }
  });
});

describe('Phase 8 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };

  it('lets the front desk and managers see whether messages went out', () => {
    for (const role of ['business-admin', 'branch-manager', 'receptionist']) {
      expect(grants(role), role).toContain('notifications.view');
    }
  });

  it('leaves message settings, templates and campaigns to administrators', () => {
    expect(grants('business-admin')).toEqual(
      expect.arrayContaining(['notifications.manage', 'marketing.view', 'marketing.manage']),
    );
    for (const role of [
      'branch-manager',
      'receptionist',
      'beautician',
      'accountant',
      'inventory-manager',
    ]) {
      expect(grants(role), role).not.toContain('notifications.manage');
      expect(grants(role), role).not.toContain('marketing.manage');
    }
  });

  it('keeps client messages away from beauticians, accountants and stores', () => {
    for (const role of ['beautician', 'accountant', 'inventory-manager']) {
      expect(grants(role), role).not.toContain('notifications.view');
      expect(grants(role), role).not.toContain('marketing.view');
    }
  });
});

describe('Phase 9 role grants', () => {
  const grants = (key: string): readonly string[] => {
    const role = SYSTEM_TENANT_ROLES.find((r) => r.key === key);
    return role && role.permissions !== 'ALL' ? role.permissions : [];
  };

  it('leaves online booking rules and deposits to administrators', () => {
    expect(grants('business-admin')).toContain('online-booking.manage');
    for (const role of [
      'branch-manager',
      'receptionist',
      'beautician',
      'accountant',
      'inventory-manager',
    ]) {
      expect(grants(role), role).not.toContain('online-booking.manage');
    }
  });

  it('lets the front desk run the waitlist and use deposits at the till', () => {
    for (const permission of ['appointments.view', 'appointments.create', 'sales.create']) {
      expect(grants('receptionist')).toContain(permission);
    }
  });
});
