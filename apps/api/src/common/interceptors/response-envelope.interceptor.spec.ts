import { type CallHandler, type ExecutionContext, StreamableFile } from '@nestjs/common';
import { firstValueFrom, of } from 'rxjs';
import { CursorPaginatedResult, TimeIdCursor } from '../dto/cursor-pagination.dto.js';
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

  it('adds cursor meta for CursorPaginatedResult', async () => {
    expect(await wrap(new CursorPaginatedResult(['a'], { limit: 1, nextCursor: 'abc' }))).toEqual({
      data: ['a'],
      meta: { limit: 1, nextCursor: 'abc' },
    });
  });

  it('round-trips keyset cursors and rejects garbage', () => {
    const at = new Date('2026-12-19T04:30:00.000Z');
    const id = '0193f0c4-0000-7000-8000-000000000001';
    expect(TimeIdCursor.decode(TimeIdCursor.encode(at, id))).toEqual({ createdAt: at, id });
    expect(TimeIdCursor.decode('not-a-cursor')).toBeNull();
  });

  it('sends files as they are', async () => {
    const file = new StreamableFile(Buffer.from('a,b'));
    expect(await wrap(file)).toBe(file);
  });

  it('leaves empty (204) responses empty', async () => {
    expect(await wrap(undefined)).toBeUndefined();
  });
});
