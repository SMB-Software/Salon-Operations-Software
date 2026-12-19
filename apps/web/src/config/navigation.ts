import type { PermissionKey } from '@salon/shared';
import {
  BarChart3,
  Boxes,
  CalendarDays,
  CreditCard,
  Gift,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  Percent,
  Receipt,
  Scissors,
  Settings,
  UserRound,
  Users,
} from 'lucide-react';

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Hidden when the user lacks this permission (Phase 1+). UI convenience only. */
  permission?: PermissionKey;
  /** Roadmap phase that delivers the module. Items of later phases render disabled. */
  phase: number;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

/** The phase whose modules are currently live. Bump as phases ship. */
export const CURRENT_PHASE = 0;

export const navigation: NavGroup[] = [
  {
    title: 'Overview',
    items: [{ title: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, phase: 0 }],
  },
  {
    title: 'Front desk',
    items: [
      { title: 'Appointments', href: '/appointments', icon: CalendarDays, phase: 2 },
      { title: 'Clients', href: '/customers', icon: UserRound, phase: 2 },
      { title: 'Point of sale', href: '/pos', icon: CreditCard, phase: 3 },
    ],
  },
  {
    title: 'Business',
    items: [
      { title: 'Services', href: '/services', icon: Scissors, phase: 2 },
      { title: 'Staff', href: '/employees', icon: Users, phase: 2 },
      { title: 'Commissions', href: '/commissions', icon: Percent, phase: 4 },
      { title: 'Packages', href: '/packages', icon: Gift, phase: 5 },
      { title: 'Inventory', href: '/inventory', icon: Boxes, phase: 6 },
      { title: 'Expenses', href: '/expenses', icon: Receipt, phase: 7 },
      { title: 'Reports', href: '/reports', icon: BarChart3, phase: 7 },
      { title: 'Marketing', href: '/marketing', icon: Megaphone, phase: 8 },
    ],
  },
  {
    title: 'Administration',
    items: [
      {
        title: 'Settings',
        href: '/settings',
        icon: Settings,
        permission: 'settings.view',
        phase: 1,
      },
    ],
  },
];

/**
 * Filters navigation by permission. With no session yet (Phase 0) `permissions`
 * is null and every item is listed; unavailable modules are shown disabled.
 */
export function visibleNavigation(permissions: ReadonlySet<string> | null): NavGroup[] {
  return navigation
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.permission || permissions === null || permissions.has(item.permission),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

export const isAvailable = (item: NavItem) => item.phase <= CURRENT_PHASE;
