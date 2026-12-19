import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { ApiSuccessResponse } from '@salon/shared';
import { type Observable, map } from 'rxjs';
import { PaginatedResult } from '../dto/pagination.dto.js';

/**
 * Wraps every successful response as `{ data }` (or `{ data, meta }` for
 * PaginatedResult). Handlers that return nothing (204) are left empty.
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((body: unknown): ApiSuccessResponse<unknown> | undefined => {
        if (body === undefined) return undefined;
        if (body instanceof PaginatedResult) {
          return { data: body.items, meta: body.meta };
        }
        return { data: body };
      }),
    );
  }
}
