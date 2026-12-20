import type { Metadata } from 'next';
import { SalesSettingsPanel } from '@/features/sales/components/sales-settings-panel';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Sales settings' };

export default function SalesSettingsPage() {
  return <SalesSettingsPanel />;
}
