'use client';

import { visibleNavigation } from '@/config/navigation';
import { cn } from '@/lib/utils';
import { useSessionPermissions } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { BrandMark } from './brand-mark';
import { SidebarNav } from './sidebar-nav';

/** Desktop sidebar (lg and up). On smaller screens MobileNav renders the same items in a sheet. */
export function AppSidebar() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const groups = visibleNavigation(useSessionPermissions());

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[4.5rem]' : 'w-64',
      )}
    >
      <div className={cn('flex h-16 items-center px-4', collapsed && 'justify-center px-0')}>
        <BrandMark compact={collapsed} />
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <SidebarNav groups={groups} collapsed={collapsed} />
      </div>
    </aside>
  );
}
