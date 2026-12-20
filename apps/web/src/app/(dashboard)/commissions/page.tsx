import type { Metadata } from 'next';
import { CommissionsHome } from '@/features/commissions/components/commissions-home';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Commissions' };

export default function Page() {
  return <CommissionsHome />;
}
