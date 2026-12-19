import type { AuthTokenResponse, MeResponse, PermissionKey } from '@salon/shared';
import { useMemo } from 'react';
import { create } from 'zustand';

/**
 * The signed-in session, in memory only (docs/08): the access token never
 * touches localStorage. A reload starts at `unknown`; SessionBootstrap then
 * calls POST /auth/refresh, which uses the HttpOnly refresh cookie.
 */
export type SessionStatus = 'unknown' | 'authenticated' | 'anonymous';

interface SessionState {
  status: SessionStatus;
  accessToken: string | null;
  me: MeResponse | null;
  /** Branch chosen in the header switcher (null = all the user can access). */
  branchId: string | null;
  setAuth: (auth: AuthTokenResponse) => void;
  setMe: (me: MeResponse) => void;
  setBranch: (branchId: string | null) => void;
  clear: () => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  status: 'unknown',
  accessToken: null,
  me: null,
  branchId: null,
  setAuth: (auth) =>
    set((state) => ({
      status: 'authenticated',
      accessToken: auth.accessToken,
      me: auth.me,
      branchId: keepBranch(state.branchId, auth.me),
    })),
  setMe: (me) => set((state) => ({ me, branchId: keepBranch(state.branchId, me) })),
  setBranch: (branchId) => set({ branchId }),
  clear: () => set({ status: 'anonymous', accessToken: null, me: null, branchId: null }),
}));

/** Keeps the selected branch only while it is still one the user can access. */
function keepBranch(branchId: string | null, me: MeResponse): string | null {
  return branchId && me.branches.some((b) => b.id === branchId) ? branchId : null;
}

/** Permission check for UI convenience; the API is the authority. */
export function hasPermission(me: MeResponse | null, permission: PermissionKey): boolean {
  return Boolean(me?.permissions.includes(permission));
}

export const usePermission = (permission: PermissionKey): boolean =>
  useSessionStore((s) => hasPermission(s.me, permission));

/** The session's permissions as a set (null while the session loads). */
export function useSessionPermissions(): ReadonlySet<string> | null {
  const permissions = useSessionStore((s) => s.me?.permissions);
  return useMemo(() => (permissions ? new Set(permissions) : null), [permissions]);
}
