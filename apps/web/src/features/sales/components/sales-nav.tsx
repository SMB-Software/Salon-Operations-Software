'use client';

import type { PermissionKey } from '@salon/shared';
import { Gift, Globe, Landmark, ReceiptText } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useSessionPermissions } from '@/stores/session-store';

const sections: {
  href: string;
  title: string;
  icon: typeof Gift;
  permission: readonly PermissionKey[];
}[] = [
  { href: '/sales', title: 'Invoices', icon: ReceiptText, permission: ['sales.view'] },
  {
    href: '/sales/cash-drawer',
    title: 'Cash drawer',
    icon: Landmark,
    permission: ['cash-drawer.manage', 'sales.view'],
  },
  { href: '/sales/gift-vouchers', title: 'Gift vouchers', icon: Gift, permission: ['sales.view'] },
  // Deposits clients paid when booking online (Phase 9).
  { href: '/sales/deposits', title: 'Online deposits', icon: Globe, permission: ['sales.view'] },
];

/** Sales sections the user may open (UI convenience; the API enforces access). */
export function SalesNav() {
  const pathname = usePathname();
  const permissions = useSessionPermissions();
  const visible = sections.filter((s) => s.permission.some((p) => permissions?.has(p)));
  if (visible.length < 2) return null;

  return (
    <nav aria-label="Sales" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {visible.map(({ href, title, icon: Icon }) => {
        const active =
          href === '/sales'
            ? pathname === '/sales' || pathname.startsWith('/sales/invoices')
            : pathname.startsWith(href);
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
