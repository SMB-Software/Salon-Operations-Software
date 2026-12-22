import { AppShell } from '@/components/layout/app-shell';
import { SessionGuard } from '@/features/auth/components/session-guard';
import { UserMenu } from '@/features/auth/components/user-menu';
import { InboxBell } from '@/features/notifications/components/inbox-bell';
import { BranchSwitcher, BusinessSwitcher } from '@/features/tenants/components/business-switcher';

/** The app: signed in, with an active business (SessionGuard redirects otherwise). */
export default function DashboardLayout({ children }: LayoutProps<'/'>) {
  return (
    <SessionGuard require="business">
      <AppShell
        headerStart={
          <>
            <BusinessSwitcher />
            <BranchSwitcher />
          </>
        }
        headerEnd={
          <>
            <InboxBell />
            <UserMenu />
          </>
        }
      >
        {children}
      </AppShell>
    </SessionGuard>
  );
}
