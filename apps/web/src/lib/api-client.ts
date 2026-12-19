import {
  REQUEST_ID_HEADER,
  type ApiErrorCode,
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type PaginationMeta,
} from '@salon/shared';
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
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null | string[]>;
}

function buildUrl(path: string, query?: ApiRequestOptions['query']): string {
  const url = new URL(`${publicEnv.NEXT_PUBLIC_API_URL}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, String(v));
  }
  return url.toString();
}

async function request<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiSuccessResponse<T>> {
  const { body, query, headers, ...init } = options;
  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        // Phase 1: Authorization: Bearer <access token from the session store>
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
  post: async <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    (await request<T>(path, { ...options, method: 'POST', body })).data,
  patch: async <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    (await request<T>(path, { ...options, method: 'PATCH', body })).data,
  delete: async (path: string, options?: ApiRequestOptions) => {
    await request<void>(path, { ...options, method: 'DELETE' });
  },
};
