import { siteConfig } from '@/config/site';

/**
 * Pages for a business's clients (Phase 9): the booking page, a booking's
 * private link, the test checkout. No sign-in and no app shell.
 */
export default function PublicLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-dvh flex-col bg-muted/30">
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:py-12">{children}</main>
      <footer className="py-6 text-center text-xs text-muted-foreground">
        Booking by {siteConfig.name}
      </footer>
    </div>
  );
}
