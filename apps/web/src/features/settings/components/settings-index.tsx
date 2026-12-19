'use client';

import { Settings } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { useSessionPermissions } from '@/stores/session-store';
import { firstSettingsSection } from './settings-nav';

/** /settings: opens the first section you may see. */
export function SettingsIndex() {
  const router = useRouter();
  const target = firstSettingsSection(useSessionPermissions());
  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);
  return target ? null : (
    <EmptyState
      icon={Settings}
      title="Nothing to configure"
      description="Your role doesn't include access to business settings. Ask an owner if you need it."
    />
  );
}
