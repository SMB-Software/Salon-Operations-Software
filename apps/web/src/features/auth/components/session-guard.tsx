'use client';

import { Loader2, WifiOff } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { refreshSession } from '@/lib/api-client';
import { useSessionStore } from '@/stores/session-store';
import { afterSignIn, setupRoute } from '../session-routing';

interface SessionGuardProps {
  children: React.ReactNode;
  /**
   * `business`: needs an active business (the app).
   * `account`: any signed-in user (onboarding, choosing a business).
   */
  require: 'business' | 'account';
}

/**
 * Route protection (convenience: the API enforces access). Redirects
 * signed-out visitors to /login?next=…, and signed-in users without an active
 * business to onboarding or the business picker.
 */
export function SessionGuard({ children, require }: SessionGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const status = useSessionStore((s) => s.status);
  const me = useSessionStore((s) => s.me);
  const [offline, setOffline] = useState(false);

  const target =
    status === 'anonymous'
      ? `/login?next=${encodeURIComponent(pathname)}`
      : status === 'authenticated' && me && require === 'business'
        ? setupRoute(me)
        : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);

  // A failed bootstrap (network) leaves the status unknown: offer a retry.
  useEffect(() => {
    if (status !== 'unknown') return;
    const timer = setTimeout(() => setOffline(true), 8_000);
    return () => clearTimeout(timer);
  }, [status]);

  if (status === 'authenticated' && !target) return <>{children}</>;

  if (offline && status === 'unknown') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <WifiOff className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-muted-foreground">We couldn&apos;t reach the server.</p>
        <Button
          variant="outline"
          onClick={() => {
            setOffline(false);
            refreshSession().catch(() => setOffline(true));
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-center justify-center" role="status">
      <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden />
      <span className="sr-only">Loading your session…</span>
    </div>
  );
}

/**
 * For sign-in pages: once a session exists (already signed in on arrival, or
 * just signed in by the page's form), go where it belongs. The single place
 * that navigates after sign-in, so forms only update the session.
 */
export function RedirectWhenSignedIn({ next }: { next?: string | null }) {
  const router = useRouter();
  const me = useSessionStore((s) => (s.status === 'authenticated' ? s.me : null));
  useEffect(() => {
    if (me) router.replace(afterSignIn(me, next));
  }, [router, me, next]);
  return null;
}
