'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { isAvailable, type NavGroup } from '@/config/navigation';
import { cn } from '@/lib/utils';

interface SidebarNavProps {
  groups: NavGroup[];
  collapsed?: boolean;
  onNavigate?: () => void;
}

export function SidebarNav({ groups, collapsed = false, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();
  const t = useTranslations('nav');
  const soon = useTranslations('common')('soon');

  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.title} className="flex flex-col gap-1">
          {!collapsed && (
            <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              {t(`groups.${group.key}`)}
            </p>
          )}
          {group.items.map((item) => {
            const Icon = item.icon;
            const title = t(item.key);
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const base = cn(
              'group flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
              collapsed && 'justify-center px-0',
            );

            if (!isAvailable(item)) {
              return (
                <span
                  key={item.href}
                  aria-disabled="true"
                  title={`${title}: arrives in phase ${item.phase}`}
                  className={cn(base, 'cursor-not-allowed text-sidebar-foreground/45')}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {!collapsed && (
                    <>
                      <span className="flex-1 truncate">{title}</span>
                      <Badge variant="muted" className="text-[10px]">
                        {soon}
                      </Badge>
                    </>
                  )}
                  {collapsed && (
                    <span className="sr-only">
                      {title} ({soon})
                    </span>
                  )}
                </span>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? title : undefined}
                className={cn(
                  base,
                  active
                    ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                {collapsed ? (
                  <span className="sr-only">{title}</span>
                ) : (
                  <span className="truncate">{title}</span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
