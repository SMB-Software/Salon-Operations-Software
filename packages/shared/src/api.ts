import type { CursorPaginationMeta, PaginationMeta } from './pagination.js';

/** Every successful API response body. `meta` is present on paginated lists. */
export interface ApiSuccessResponse<T> {
  data: T;
  meta?: PaginationMeta | CursorPaginationMeta;
}

/** Every error response body. See docs/11-api-standards.md. */
export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    /** Field-level validation messages, keyed by field path. */
    details?: Record<string, string[]>;
    requestId: string;
    timestamp: string;
    path: string;
  };
}

export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'UNPROCESSABLE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Header that carries the request correlation id, in both directions. */
export const REQUEST_ID_HEADER = 'x-request-id';

export const API_PREFIX = 'api';
export const API_DEFAULT_VERSION = '1';
