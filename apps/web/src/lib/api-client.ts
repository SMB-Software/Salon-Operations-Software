import {
  REQUEST_ID_HEADER,
  type ApiErrorCode,
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type AuthTokenResponse,
  type CursorPaginationMeta,
  type PaginationMeta,
} from '@salon/shared';
import { useSessionStore } from '@/stores/session-store';
import { publicEnv } from './env';

/** An error returned by the API (or a network failure, code NETWORK_ERROR). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | 'NETWORK_ERROR',
    message: string,
    readonly details?: Record<string, string[]>,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** The business-rule reason (`details._reason`), e.g. "LAST_OWNER". */
  get reason(): string | undefined {
    return this.details?._reason?.[0];
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null | string[]>;
  /** Send the access token and refresh it once on a 401 (default true). */
  auth?: boolean;
}

function buildUrl(path: string, query?: ApiRequestOptions['query']): string {
  const url = new URL(`${publicEnv.NEXT_PUBLIC_API_URL}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, String(v));
  }
  return url.toString();
}

async function send<T>(path: string, options: ApiRequestOptions): Promise<ApiSuccessResponse<T>> {
  const { body, query, headers, auth = true, ...init } = options;
  const token = auth ? useSessionStore.getState().accessToken : null;
  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      ...init,
      // The refresh cookie lives on the API origin (Path=/api/v1/auth); browsers
      // only send it to the auth endpoints, and only with credentials included.
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection.');
  }

  if (response.status === 204) return { data: undefined as T };

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = (payload as ApiErrorResponse | undefined)?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `Request failed (${response.status})`,
      error?.details,
      error?.requestId ?? response.headers.get(REQUEST_ID_HEADER) ?? undefined,
    );
  }
  return payload as ApiSuccessResponse<T>;
}

async function request<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiSuccessResponse<T>> {
  try {
    return await send<T>(path, options);
  } catch (error) {
    // An expired access token: refresh once (shared by concurrent requests), retry once.
    const canRefresh =
      options.auth !== false &&
      error instanceof ApiError &&
      error.status === 401 &&
      useSessionStore.getState().accessToken !== null;
    if (!canRefresh || !(await refreshSession())) throw error;
    return send<T>(path, options);
  }
}

let refreshing: Promise<boolean> | null = null;

/**
 * Exchanges the refresh cookie for a new access token and session.
 * Resolves false (and clears the session) when the cookie is missing, expired
 * or revoked. Throws ApiError NETWORK_ERROR when the API is unreachable, so a
 * flaky connection doesn't sign anyone out.
 *
 * Single-flight within the tab, and serialised across tabs with the Web Locks
 * API: the refresh token rotates on every use, so two tabs must not race.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= withRefreshLock(async () => {
    try {
      const res = await send<AuthTokenResponse>('/auth/refresh', { method: 'POST', auth: false });
      useSessionStore.getState().setAuth(res.data);
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NETWORK_ERROR') throw error;
      useSessionStore.getState().clear();
      return false;
    }
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

function withRefreshLock<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    return navigator.locks.request('salon-auth-refresh', work);
  }
  return work();
}

/**
 * Thin typed client for the NestJS API. Unwraps the `{ data }` envelope.
 * Use from TanStack Query hooks in features/<module>/api, not from components.
 */
export const api = {
  get: async <T>(path: string, options?: ApiRequestOptions) =>
    (await request<T>(path, { ...options, method: 'GET' })).data,
  list: async <T>(path: string, options?: ApiRequestOptions) => {
    const res = await request<T[]>(path, { ...options, method: 'GET' });
    return { items: res.data, meta: res.meta as PaginationMeta };
  },
  /** Keyset-paginated lists (e.g. the audit log): `meta.nextCursor`. */
  cursor: async <T>(path: string, options?: ApiRequestOptions) => {
    const res = await request<T[]>(path, { ...options, method: 'GET' });
    return { items: res.data, meta: res.meta as CursorPaginationMeta };
  },
  post: async <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    (await request<T>(path, { ...options, method: 'POST', body })).data,
  patch: async <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    (await request<T>(path, { ...options, method: 'PATCH', body })).data,
  /** Replaces a whole collection (opening hours, a weekly schedule). */
  put: async <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    (await request<T>(path, { ...options, method: 'PUT', body })).data,
  delete: async (path: string, options?: ApiRequestOptions) => {
    await request<void>(path, { ...options, method: 'DELETE' });
  },
};
