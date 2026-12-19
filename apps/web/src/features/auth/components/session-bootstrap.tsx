'use client';

import { useEffect } from 'react';
import { refreshSession } from '@/lib/api-client';
import { useSessionStore } from '@/stores/session-store';

/**
 * Restores the session after a page load: the access token lives in memory
 * only, so the first thing the app does is exchange the HttpOnly refresh
 * cookie for a new one. Network failures leave the status `unknown`; the
 * guards show a retry instead of signing the user out.
 */
export function SessionBootstrap() {
  useEffect(() => {
    if (useSessionStore.getState().status === 'unknown') {
      refreshSession().catch(() => {
        /* offline: guards offer a retry */
      });
    }
  }, []);
  return null;
}
