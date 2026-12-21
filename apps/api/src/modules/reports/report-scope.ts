import { addDays, sumMoney } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import type { TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { BranchesService } from '../branches/branches.service.js';

/**
 * Which rows a report reads: one business, the branches the caller asked for
 * and may see (BR-F3), and a range of local business dates. Dates are the
 * branch's local dates stored on every document, so "a day" is the
 * business's day, not the server's (tenant and branch time zones).
 */
export interface ReportScope {
  tenantId: string;
  /** Null: every branch (the caller sees them all and asked for none). */
  branchIds: string[] | null;
  /** The branch asked for, echoed in the report. */
  branchId: string | null;
  from: string;
  to: string;
}

/** 422 unless `from` ≤ `to` and the range is at most `maxDays` long. */
export function checkRange(from: string, to: string, maxDays: number): void {
  if (to < from) throw businessRule('INVALID_RANGE', '"to" must not be before "from"');
  if (addDays(from, maxDays - 1) < to) {
    throw businessRule('RANGE_TOO_LONG', `A report covers at most ${maxDays} days`);
  }
}

export async function resolveScope(
  tx: TenantTransaction,
  branches: BranchesService,
  query: { branchId?: string; from: string; to: string },
): Promise<ReportScope> {
  if (query.branchId) await branches.requireAccessible(tx, query.branchId);
  const allowed = query.branchId ? [query.branchId] : RequestContext.branchFilter();
  return {
    tenantId: RequestContext.requireTenantId(),
    branchIds: allowed ? [...allowed] : null,
    branchId: query.branchId ?? null,
    from: query.from,
    to: query.to,
  };
}

/** `AND <column> = ANY(branches)` when the scope is limited. */
export const inBranches = (scope: ReportScope, column: Prisma.Sql): Prisma.Sql =>
  scope.branchIds ? Prisma.sql`AND ${column} = ANY(${scope.branchIds}::uuid[])` : Prisma.empty;

/** `<column> BETWEEN from AND to` (local dates). */
export const inRange = (scope: ReportScope, column: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`${column} BETWEEN ${scope.from}::date AND ${scope.to}::date`;

/** How rows are grouped: by local day, by month, by branch, or all together. */
export type GroupBy = 'day' | 'month' | 'branch' | 'all';

export function groupKey(by: GroupBy, date: Prisma.Sql, branch: Prisma.Sql): Prisma.Sql {
  switch (by) {
    case 'day':
      return Prisma.sql`to_char(${date}, 'YYYY-MM-DD')`;
    case 'month':
      return Prisma.sql`to_char(${date}, 'YYYY-MM')`;
    case 'branch':
      return Prisma.sql`${branch}::text`;
    default:
      return Prisma.sql`'all'`;
  }
}

/** A SQL decimal string (or nothing) as money with 2 decimals. */
export const money = (value: string | null | undefined): string => sumMoney([value ?? '0']);
