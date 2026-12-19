import type { Metadata } from 'next';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { BusinessPicker } from '@/features/tenants/components/business-picker';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Choose a business' };

export default function SelectBusinessPage() {
  return (
    <div className="space-y-8">
      <AuthHeading title="Choose a business" description="Which business are you working in?" />
      <BusinessPicker />
    </div>
  );
}
