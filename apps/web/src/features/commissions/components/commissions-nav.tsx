'use client';

import type { PermissionKey } from '@salon/shared';
import { ListChecks, PieChart, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useSessionPermissions } from '@/stores/session-store';

const sections: {
  href: string;
  title: string;
  icon: typeof PieChart;
  permission: readonly PermissionKey[];
}[] = [
  { href: '/commissions', title: 'Overview', icon: PieChart, permission: ['commissions.view'] },
  {
    href: '/commissions/rules',
    title: 'Rules',
    icon: ListChecks,
    permission: ['commissions.view', 'commissions.manage'],
  },
  {
    href: '/commissions/mine',
    title: 'My commissions',
    icon: UserRound,
    permission: ['commissions.view-own'],
  },
];

/** Commission sections the user may open (UI convenience; the API enforces access). */
export function CommissionsNav() {
  const pathname = usePathname();
  const permissions = useSessionPermissions();
  const visible = sections.filter((s) => s.permission.some((p) => permissions?.has(p)));
  if (visible.length < 2) return null;

  return (
    <nav aria-label="Commissions" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {visible.map(({ href, title, icon: Icon }) => {
        const active =
          href === '/commissions'
            ? pathname === '/commissions' || pathname.startsWith('/commissions/staff')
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
