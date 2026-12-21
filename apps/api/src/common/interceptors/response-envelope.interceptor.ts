import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import type { ApiSuccessResponse } from '@salon/shared';
import { type Observable, map } from 'rxjs';
import { CursorPaginatedResult } from '../dto/cursor-pagination.dto.js';
import { PaginatedResult } from '../dto/pagination.dto.js';

/**
 * Wraps every successful response as `{ data }` (or `{ data, meta }` for
 * PaginatedResult and CursorPaginatedResult). Handlers that return nothing (204) are left empty,
 * and files (StreamableFile: exports, receipts) are sent as they are.
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((body: unknown): ApiSuccessResponse<unknown> | StreamableFile | undefined => {
        if (body === undefined) return undefined;
        if (body instanceof StreamableFile) return body;
        if (body instanceof PaginatedResult || body instanceof CursorPaginatedResult) {
          return { data: body.items, meta: body.meta };
        }
        return { data: body };
      }),
    );
  }
}
