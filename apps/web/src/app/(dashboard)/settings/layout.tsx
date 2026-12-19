import { PageHeader } from '@/components/shared/page-header';
import { SettingsNav } from '@/features/settings/components/settings-nav';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export default function SettingsLayout({ children }: LayoutProps<'/settings'>) {
  return (
    <div className="space-y-8">
      <PageHeader title="Settings" description="Your business, branches, team and access." />
      <div className="grid gap-6 lg:grid-cols-[13rem_1fr]">
        <SettingsNav />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
