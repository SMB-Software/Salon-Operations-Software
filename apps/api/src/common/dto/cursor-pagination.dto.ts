import { ApiPropertyOptional } from '@nestjs/swagger';
import type { CursorPaginationMeta } from '@salon/shared';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/**
 * Base query for high-volume feeds (audit log, later stock movements):
 * `?limit=50&cursor=<meta.nextCursor of the previous page>`.
 */
export class CursorQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 50;

  @ApiPropertyOptional({ description: 'Opaque cursor from meta.nextCursor' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}

/** Return this from a controller to get `{ data: items, meta: { limit, nextCursor } }`. */
export class CursorPaginatedResult<T> {
  constructor(
    readonly items: T[],
    readonly meta: CursorPaginationMeta,
  ) {}
}

/** Cursor for keyset pagination ordered by (createdAt DESC, id DESC). */
export const TimeIdCursor = {
  encode(createdAt: Date, id: string): string {
    return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
  },
  /** Null when the cursor is malformed (callers answer 400). */
  decode(cursor: string): { createdAt: Date; id: string } | null {
    const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    if (!iso || !id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    const createdAt = new Date(iso);
    return Number.isNaN(createdAt.getTime()) ? null : { createdAt, id };
  },
};
