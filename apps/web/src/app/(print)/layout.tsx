import { SessionGuard } from '@/features/auth/components/session-guard';

/**
 * Printable documents (receipts): signed in with an active business, but
 * without the app shell, so the page prints as the document alone.
 */
export default function PrintLayout({ children }: LayoutProps<'/'>) {
  return (
    <SessionGuard require="business">
      <main className="min-h-dvh bg-muted/30 px-4 py-8 print:bg-transparent print:p-0">
        {children}
      </main>
    </SessionGuard>
  );
}
