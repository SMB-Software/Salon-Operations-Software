'use client';

import type { PermissionKey } from '@salon/shared';
import {
  Building2,
  CalendarCheck2,
  DatabaseBackup,
  History,
  MapPin,
  MessageSquareText,
  Percent,
  ShieldCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useSessionPermissions } from '@/stores/session-store';

const sections: { href: string; title: string; icon: typeof Users; permission: PermissionKey }[] = [
  { href: '/settings/business', title: 'Business', icon: Building2, permission: 'settings.view' },
  { href: '/settings/branches', title: 'Branches', icon: MapPin, permission: 'branches.view' },
  { href: '/settings/sales', title: 'Sales', icon: Percent, permission: 'settings.view' },
  {
    href: '/settings/messages',
    title: 'Messages',
    icon: MessageSquareText,
    permission: 'notifications.manage',
  },
  {
    href: '/settings/online-booking',
    title: 'Online booking',
    icon: CalendarCheck2,
    permission: 'online-booking.manage',
  },
  { href: '/settings/team', title: 'Team', icon: Users, permission: 'users.view' },
  { href: '/settings/roles', title: 'Roles', icon: ShieldCheck, permission: 'roles.view' },
  { href: '/settings/audit-log', title: 'Audit log', icon: History, permission: 'audit-logs.view' },
  { href: '/settings/data', title: 'Your data', icon: DatabaseBackup, permission: 'data.export' },
];

/** Settings sections the user may open (UI convenience; the API enforces access). */
export function SettingsNav() {
  const pathname = usePathname();
  const permissions = useSessionPermissions();
  const visible = sections.filter((s) => permissions?.has(s.permission));

  return (
    <nav aria-label="Settings" className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:flex-col">
      {visible.map(({ href, title, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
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

/** The first settings section the user may open (for /settings). */
export function firstSettingsSection(permissions: ReadonlySet<string> | null): string | null {
  return sections.find((s) => permissions?.has(s.permission))?.href ?? null;
}
