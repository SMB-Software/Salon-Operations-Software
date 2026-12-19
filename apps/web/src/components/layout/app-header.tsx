'use client';

import { Bell, LogIn, PanelLeft } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useUiStore } from '@/stores/ui-store';
import { MobileNav } from './mobile-nav';

export function AppHeader() {
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70 sm:px-6">
      <MobileNav />
      <Button
        variant="ghost"
        size="icon-sm"
        className="hidden lg:inline-flex"
        onClick={toggleSidebar}
        aria-label="Toggle sidebar"
      >
        <PanelLeft />
      </Button>

      {/* Phase 1: business & branch switcher (from the session) goes here. */}
      <div className="flex-1" />

      <Button variant="ghost" size="icon-sm" aria-label="Notifications (coming soon)" disabled>
        <Bell />
      </Button>
      {/* Phase 1: user menu (profile, switch business, sign out) replaces this link. */}
      <Button variant="outline" size="sm" asChild>
        <Link href="/login">
          <LogIn />
          Sign in
        </Link>
      </Button>
    </header>
  );
}
