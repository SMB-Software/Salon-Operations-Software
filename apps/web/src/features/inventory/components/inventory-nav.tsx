'use client';

import type { PermissionKey } from '@salon/shared';
import {
  ArrowLeftRight,
  Boxes,
  ClipboardList,
  FlaskConical,
  History,
  Package,
  Truck,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useSessionPermissions } from '@/stores/session-store';

const sections: {
  href: string;
  title: string;
  icon: typeof Boxes;
  /** Any of these opens the section (the API enforces access). */
  permissions: readonly PermissionKey[];
}[] = [
  { href: '/inventory', title: 'Stock', icon: Boxes, permissions: ['inventory.view'] },
  {
    href: '/inventory/products',
    title: 'Products',
    icon: Package,
    permissions: ['inventory.view', 'inventory.manage'],
  },
  {
    href: '/inventory/purchasing',
    title: 'Purchasing',
    icon: ClipboardList,
    permissions: ['purchase-orders.manage', 'purchase-orders.receive'],
  },
  {
    href: '/inventory/transfers',
    title: 'Transfers',
    icon: ArrowLeftRight,
    permissions: ['inventory.transfer', 'inventory.view'],
  },
  {
    href: '/inventory/movements',
    title: 'Movements',
    icon: History,
    permissions: ['inventory.view'],
  },
  {
    href: '/inventory/suppliers',
    title: 'Suppliers',
    icon: Truck,
    permissions: ['suppliers.view', 'suppliers.manage'],
  },
  {
    href: '/inventory/setup',
    title: 'Recipes & policy',
    icon: FlaskConical,
    permissions: ['inventory.manage'],
  },
];

/** Everything that opens some part of the inventory area (for the sidebar). */
export const INVENTORY_PERMISSIONS: readonly PermissionKey[] = [
  ...new Set(sections.flatMap((s) => s.permissions)),
];

const allowed = (permissions: ReadonlySet<string> | null, keys: readonly PermissionKey[]) =>
  Boolean(permissions && keys.some((k) => permissions.has(k)));

/** The first section the user may open: the landing page when /inventory is not theirs. */
export function useFirstInventorySection(): string | null {
  const permissions = useSessionPermissions();
  return sections.find((s) => allowed(permissions, s.permissions))?.href ?? null;
}

/** Inventory sections the user may open. */
export function InventoryNav() {
  const pathname = usePathname();
  const permissions = useSessionPermissions();
  const visible = sections.filter((s) => allowed(permissions, s.permissions));
  if (visible.length < 2) return null;

  return (
    <nav aria-label="Inventory" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {visible.map(({ href, title, icon: Icon }) => {
        const active =
          href === '/inventory' ? pathname === '/inventory' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors',
              active
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden />
            {title}
          </Link>
        );
      })}
    </nav>
  );
}
