'use client';

import type { AuthTokenResponse, MeResponse } from '@salon/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import { useSessionStore } from '@/stores/session-store';
import { api } from './api-client';
import type { FormatContext } from './format';

/**
 * Session hooks shared by several features (switching business, re-reading
 * /auth/me). Sign-in flows themselves live in features/auth.
 */

/**
 * Replaces the session with a newly issued one. Cached server data belonged
 * to the previous session or business, so it is dropped.
 */
export function useStartSession() {
  const queryClient = useQueryClient();
  const setAuth = useSessionStore((s) => s.setAuth);
  return (auth: AuthTokenResponse) => {
    queryClient.clear();
    setAuth(auth);
  };
}

export function useSwitchTenant() {
  const start = useStartSession();
  return useMutation({
    mutationFn: (tenantId: string) =>
      api.post<AuthTokenResponse>('/auth/switch-tenant', { tenantId }),
    onSuccess: start,
  });
}

/** Re-reads /auth/me into the session (after profile, branch or access changes). */
export function useReloadMe() {
  const setMe = useSessionStore((s) => s.setMe);
  return async () => setMe(await api.get<MeResponse>('/auth/me'));
}

/** Locale, currency and time zone for formatting, from the active business. */
export function useFormatContext(): FormatContext {
  const locale = useLocale();
  const tenant = useSessionStore((s) => s.me?.activeTenant);
  return {
    locale,
    currency: tenant?.currencyCode ?? 'LKR',
    timeZone: tenant?.timezone ?? 'Asia/Colombo',
  };
}

/**
 * The branch single-branch screens (calendar, rosters) work in: the header
 * selection, else the first branch the user can access.
 */
export function useWorkingBranch(): { id: string; name: string; timezone: string } | null {
  const me = useSessionStore((s) => s.me);
  const branchId = useSessionStore((s) => s.branchId);
  const branch = me?.branches.find((b) => b.id === branchId) ?? me?.branches[0];
  if (!me || !branch) return null;
  return {
    id: branch.id,
    name: branch.name,
    timezone: branch.timezone ?? me.activeTenant?.timezone ?? 'Asia/Colombo',
  };
}
