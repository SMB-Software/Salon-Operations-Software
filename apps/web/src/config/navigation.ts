import type { PermissionKey } from '@salon/shared';
import {
  BarChart3,
  Boxes,
  CalendarDays,
  CreditCard,
  Gift,
  HandCoins,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  MessagesSquare,
  Percent,
  Receipt,
  Scissors,
  Settings,
  ShieldCheck,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';

export interface NavItem {
  /** English title (en-LK source); the sidebar shows the `nav.<key>` message. */
  title: string;
  key: string;
  href: string;
  icon: LucideIcon;
  /**
   * Hidden when the user lacks this permission (any of them, for a list).
   * UI convenience only: the API enforces access.
   */
  permission?: PermissionKey | readonly PermissionKey[];
  /** Roadmap phase that delivers the module. Items of later phases render disabled. */
  phase: number;
}

export interface NavGroup {
  title: string;
  key: string;
  items: NavItem[];
}

/** The phase whose modules are currently live. Bump as phases ship. */
export const CURRENT_PHASE = 8;

export const navigation: NavGroup[] = [
  {
    title: 'Overview',
    key: 'overview',
    items: [
      { title: 'Dashboard', key: 'dashboard', href: '/dashboard', icon: LayoutDashboard, phase: 0 },
    ],
  },
  {
    title: 'Front desk',
    key: 'frontDesk',
    items: [
      {
        title: 'Appointments',
        key: 'appointments',
        href: '/appointments',
        icon: CalendarDays,
        // Beauticians hold appointments.view-own only: they see their own day.
        permission: ['appointments.view', 'appointments.view-own'],
        phase: 2,
      },
      {
        title: 'Clients',
        key: 'customers',
        href: '/customers',
        icon: UserRound,
        permission: 'customers.view',
        phase: 2,
      },
      {
        title: 'Point of sale',
        key: 'pos',
        href: '/pos',
        icon: CreditCard,
        permission: 'sales.create',
        phase: 3,
      },
      {
        title: 'Sales',
        key: 'sales',
        href: '/sales',
        icon: Wallet,
        // The cash drawer is under Sales: receptionists hold cash-drawer.manage.
        permission: ['sales.view', 'cash-drawer.manage'],
        phase: 3,
      },
      {
        title: 'Messages',
        key: 'messages',
        href: '/messages',
        icon: MessagesSquare,
        // Confirmations, reminders and campaign messages, with what happened to each.
        permission: 'notifications.view',
        phase: 8,
      },
    ],
  },
  {
    title: 'Business',
    key: 'business',
    items: [
      {
        title: 'Services',
        key: 'services',
        href: '/services',
        icon: Scissors,
        permission: 'services.view',
        phase: 2,
      },
      {
        title: 'Staff',
        key: 'employees',
        href: '/employees',
        icon: Users,
        permission: 'employees.view',
        phase: 2,
      },
      {
        title: 'Commissions',
        key: 'commissions',
        href: '/commissions',
        icon: Percent,
        // Staff hold commissions.view-own: they see their own statement.
        permission: ['commissions.view', 'commissions.view-own'],
        phase: 4,
      },
      {
        title: 'Payroll',
        key: 'payroll',
        href: '/payroll',
        icon: HandCoins,
        // Staff hold payroll.view-own: they see their own payslips.
        permission: ['payroll.view', 'payroll.view-own'],
        phase: 4,
      },
      {
        title: 'Packages & loyalty',
        key: 'packages',
        href: '/packages',
        icon: Gift,
        permission: ['packages.view', 'memberships.view', 'loyalty.view'],
        phase: 5,
      },
      {
        title: 'Inventory',
        key: 'inventory',
        href: '/inventory',
        icon: Boxes,
        permission: [
          'inventory.view',
          'inventory.manage',
          'purchase-orders.manage',
          'purchase-orders.receive',
          'inventory.transfer',
          'suppliers.view',
        ],
        phase: 6,
      },
      {
        title: 'Expenses',
        key: 'expenses',
        href: '/expenses',
        icon: Receipt,
        permission: 'expenses.view',
        phase: 7,
      },
      {
        title: 'Reports',
        key: 'reports',
        href: '/reports',
        icon: BarChart3,
        // Sales reports (reports.view), finance (reports.financial.view), stock value
        // (inventory.view). Daily sales from Phase 3; the full set from Phase 7.
        permission: ['reports.view', 'reports.financial.view', 'inventory.view'],
        phase: 3,
      },
      {
        title: 'Marketing',
        key: 'marketing',
        href: '/marketing',
        icon: Megaphone,
        permission: 'marketing.view',
        phase: 8,
      },
    ],
  },
  {
    title: 'Administration',
    key: 'administration',
    items: [
      {
        title: 'Settings',
        key: 'settings',
        href: '/settings',
        icon: Settings,
        permission: 'settings.view',
        phase: 1,
      },
    ],
  },
  {
    // Staff of the platform operator only (platform roles); hidden for everyone else.
    title: 'Platform',
    key: 'platform',
    items: [
      {
        title: 'Businesses',
        key: 'platformTenants',
        href: '/platform/tenants',
        icon: ShieldCheck,
        permission: 'platform.tenants.view',
        phase: 1,
      },
    ],
  },
];

/**
 * Filters navigation by permission (UI convenience; the API enforces access).
 * `null` (session still loading) lists every item that needs no permission.
 */
export function visibleNavigation(permissions: ReadonlySet<string> | null): NavGroup[] {
  return navigation
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!item.permission) return true;
        if (permissions === null) return false;
        const anyOf: readonly string[] =
          typeof item.permission === 'string' ? [item.permission] : item.permission;
        return anyOf.some((p) => permissions.has(p));
      }),
    }))
    .filter((group) => group.items.length > 0);
}

export const isAvailable = (item: NavItem) => item.phase <= CURRENT_PHASE;
