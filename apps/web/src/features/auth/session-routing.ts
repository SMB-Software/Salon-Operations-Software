import type { MeResponse } from '@salon/shared';

/** Where a session belongs when it can't use the app yet (null = it can). */
export function setupRoute(me: MeResponse): string | null {
  if (me.activeTenant) return null;
  return me.tenants.length ? '/select-business' : '/onboarding';
}

/**
 * A same-site path from `?next=`, or null. Rejects absolute and
 * protocol-relative URLs so the parameter can't redirect off-site.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return null;
  }
  return next;
}

/** Where to go right after signing in. */
export function afterSignIn(me: MeResponse, next?: string | null): string {
  return setupRoute(me) ?? safeNext(next) ?? '/dashboard';
}
