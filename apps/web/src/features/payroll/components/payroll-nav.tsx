'use client';

import type { PermissionKey } from '@salon/shared';
import { FileText, Settings2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useSessionPermissions } from '@/stores/session-store';

const sections: {
  href: string;
  title: string;
  icon: typeof Wallet;
  permission: readonly PermissionKey[];
}[] = [
  { href: '/payroll', title: 'Payroll runs', icon: Wallet, permission: ['payroll.view'] },
  { href: '/payroll/setup', title: 'Pay set-up', icon: Settings2, permission: ['payroll.view'] },
  {
    href: '/payroll/payslips',
    title: 'My payslips',
    icon: FileText,
    permission: ['payroll.view-own'],
  },
];

/** Payroll sections the user may open (UI convenience; the API enforces access). */
export function PayrollNav() {
  const pathname = usePathname();
  const permissions = useSessionPermissions();
  const visible = sections.filter((s) => s.permission.some((p) => permissions?.has(p)));
  if (visible.length < 2) return null;

  return (
    <nav aria-label="Payroll" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {visible.map(({ href, title, icon: Icon }) => {
        const active =
          href === '/payroll'
            ? pathname === '/payroll' || pathname.startsWith('/payroll/runs')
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
