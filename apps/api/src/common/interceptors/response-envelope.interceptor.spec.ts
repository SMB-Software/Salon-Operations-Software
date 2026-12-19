import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of } from 'rxjs';
import { PaginatedResult, PaginationQueryDto } from '../dto/pagination.dto.js';
import { ResponseEnvelopeInterceptor } from './response-envelope.interceptor.js';

const wrap = (value: unknown) =>
  firstValueFrom(
    new ResponseEnvelopeInterceptor().intercept(
      {} as ExecutionContext,
      {
        handle: () => of(value),
      } as CallHandler,
    ),
  );

describe('ResponseEnvelopeInterceptor', () => {
  it('wraps plain bodies in { data }', async () => {
    expect(await wrap({ id: 1 })).toEqual({ data: { id: 1 } });
  });

  it('adds pagination meta for PaginatedResult', async () => {
    const query = Object.assign(new PaginationQueryDto(), { page: 2, pageSize: 10 });
    expect(await wrap(PaginatedResult.of([1, 2], 25, query))).toEqual({
      data: [1, 2],
      meta: { page: 2, pageSize: 10, totalItems: 25, totalPages: 3 },
    });
  });

  it('leaves empty (204) responses empty', async () => {
    expect(await wrap(undefined)).toBeUndefined();
  });
});
