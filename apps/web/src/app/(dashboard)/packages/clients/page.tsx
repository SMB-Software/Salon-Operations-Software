import type { Metadata } from 'next';
import { ClientPackagesPanel } from '@/features/packages/components/client-packages-panel';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: "Clients' packages" };

export default function Page() {
  return <ClientPackagesPanel />;
}
