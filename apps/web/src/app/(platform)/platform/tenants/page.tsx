import type { Metadata } from 'next';
import { PageHeader } from '@/components/shared/page-header';
import { PlatformTenantsPanel } from '@/features/platform/components/platform-tenants-panel';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Businesses' };

export default function PlatformTenantsPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Businesses"
        description="Every business on the platform. Visible to platform staff only."
      />
      <PlatformTenantsPanel />
    </div>
  );
}
