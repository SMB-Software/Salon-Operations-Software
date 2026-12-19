export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export type SortOrder = 'asc' | 'desc';

/** `meta` of offset-paginated lists. */
export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

/**
 * `meta` of cursor-paginated feeds (audit log, later stock movements).
 * Pass `nextCursor` back as `?cursor=` for the next page; null means the end.
 */
export interface CursorPaginationMeta {
  limit: number;
  nextCursor: string | null;
}
