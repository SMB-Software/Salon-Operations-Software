import type { Metadata } from 'next';
import { PageHeader } from '@/components/shared/page-header';
import { AccountPanel } from '@/features/auth/components/account-panel';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Your account' };

export default function AccountPage() {
  return (
    <div className="space-y-8">
      <PageHeader title="Your account" description="Your name, language and password." />
      <AccountPanel />
    </div>
  );
}
