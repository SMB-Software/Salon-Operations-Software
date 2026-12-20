'use client';

import { Gift } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission, useSessionPermissions } from '@/stores/session-store';
import { useFirstBenefitSection } from './benefits-nav';
import { PackagesPanel } from './packages-panel';

/** /packages: the catalogue, or the first section of the area this role may open. */
export function PackagesHome() {
  const canView = usePermission('packages.view');
  const permissions = useSessionPermissions();
  const first = useFirstBenefitSection();
  const router = useRouter();

  useEffect(() => {
    if (!canView && first) router.replace(first);
  }, [canView, first, router]);

  if (canView) return <PackagesPanel />;
  if (!permissions || first) return <Skeleton className="h-64 w-full" />;
  return (
    <EmptyState
      icon={Gift}
      title="Not available to you"
      description="Your role doesn't include packages, memberships or loyalty."
    />
  );
}
