'use client';

import type { PermissionKey } from '@salon/shared';
import { Crown, Gift, Sparkles, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useSessionPermissions } from '@/stores/session-store';

const sections: {
  href: string;
  title: string;
  icon: typeof Gift;
  permission: PermissionKey;
}[] = [
  { href: '/packages', title: 'Packages', icon: Gift, permission: 'packages.view' },
  {
    href: '/packages/clients',
    title: "Clients' packages",
    icon: UserRound,
    permission: 'packages.view',
  },
  {
    href: '/packages/memberships',
    title: 'Memberships',
    icon: Crown,
    permission: 'memberships.view',
  },
  { href: '/packages/loyalty', title: 'Loyalty', icon: Sparkles, permission: 'loyalty.view' },
];

/** The first section the user may open: the landing page of /packages. */
export function useFirstBenefitSection(): string | null {
  const permissions = useSessionPermissions();
  return sections.find((s) => permissions?.has(s.permission))?.href ?? null;
}

/** Packages, memberships and loyalty sections the user may open (the API enforces access). */
export function BenefitsNav() {
  const pathname = usePathname();
  const permissions = useSessionPermissions();
  const visible = sections.filter((s) => permissions?.has(s.permission));
  if (visible.length < 2) return null;

  return (
    <nav aria-label="Packages and loyalty" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {visible.map(({ href, title, icon: Icon }) => {
        const active = href === '/packages' ? pathname === '/packages' : pathname.startsWith(href);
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
