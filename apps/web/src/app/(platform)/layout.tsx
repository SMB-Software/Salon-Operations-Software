import { AppShell } from '@/components/layout/app-shell';
import { SessionGuard } from '@/features/auth/components/session-guard';
import { UserMenu } from '@/features/auth/components/user-menu';
import { BusinessSwitcher } from '@/features/tenants/components/business-switcher';

/**
 * Platform administration: platform staff need not belong to any business,
 * so this group needs a signed-in user only. The API checks platform roles.
 */
export default function PlatformLayout({ children }: LayoutProps<'/'>) {
  return (
    <SessionGuard require="account">
      <AppShell headerStart={<BusinessSwitcher />} headerEnd={<UserMenu />}>
        {children}
      </AppShell>
    </SessionGuard>
  );
}
