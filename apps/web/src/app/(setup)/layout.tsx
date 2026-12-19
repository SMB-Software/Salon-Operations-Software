import { BrandMark } from '@/components/layout/brand-mark';
import { SessionGuard } from '@/features/auth/components/session-guard';
import { UserMenu } from '@/features/auth/components/user-menu';

/** Signed in, but not working in a business yet: onboarding and the business picker. */
export default function SetupLayout({ children }: LayoutProps<'/'>) {
  return (
    <SessionGuard require="account">
      <div className="min-h-dvh bg-muted/30">
        <header className="flex h-16 items-center justify-between border-b bg-background px-4 sm:px-6">
          <BrandMark />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-xl px-4 py-10 sm:py-16">{children}</main>
      </div>
    </SessionGuard>
  );
}
