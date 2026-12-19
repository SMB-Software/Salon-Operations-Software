import { AppShell } from '@/components/layout/app-shell';

// Phase 1: guard this group: redirect to /login when there is no session.
export default function DashboardLayout({ children }: LayoutProps<'/'>) {
  return <AppShell>{children}</AppShell>;
}
