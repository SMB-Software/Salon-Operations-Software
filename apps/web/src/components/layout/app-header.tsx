'use client';

import { Bell, PanelLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useUiStore } from '@/stores/ui-store';
import { MobileNav } from './mobile-nav';

export function AppHeader({ start, end }: { start?: React.ReactNode; end?: React.ReactNode }) {
  const t = useTranslations('shell');
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70 sm:px-6">
      <MobileNav />
      <Button
        variant="ghost"
        size="icon-sm"
        className="hidden lg:inline-flex"
        onClick={toggleSidebar}
        aria-label={t('toggleSidebar')}
      >
        <PanelLeft />
      </Button>

      <div className="flex min-w-0 flex-1 items-center gap-2">{start}</div>

      <Button variant="ghost" size="icon-sm" aria-label={t('notifications')} disabled>
        <Bell />
      </Button>
      {end}
    </header>
  );
}
