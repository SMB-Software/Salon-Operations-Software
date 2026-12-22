import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuditLogEntry } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { CursorPaginatedResult, TimeIdCursor } from '../../common/dto/cursor-pagination.dto.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { AuditLog, Prisma } from '../../generated/prisma/client.js';
import { type Snapshot, toSnapshot } from './audit-snapshot.js';
import type { ListAuditLogsQuery } from './dto/list-audit-logs.query.js';

export interface AuditActor {
  userId: string | null;
  fullName: string | null;
  email: string | null;
}

export interface AuditEntryInput {
  /** `<entity>.<verb>` in kebab-case, e.g. "branch.created", "member.roles-changed". */
  action: string;
  entityType: string;
  entityId?: string | null;
  /** Defaults to the active tenant of the request; null for platform-level events. */
  tenantId?: string | null;
  before?: Snapshot | null;
  after?: Snapshot | null;
  metadata?: Snapshot | null;
  /** Defaults to the authenticated principal. Pass explicitly for public flows. */
  actor?: AuditActor | null;
}

const jsonOrNull = (value: Snapshot | null | undefined): Prisma.InputJsonValue | undefined =>
  value ? (toSnapshot(value) as Prisma.InputJsonValue) : undefined;

/**
 * Writes and reads the append-only audit log (BR-U6, NFR-7).
 *
 * `record()` takes the caller's transaction, so the entry commits or rolls
 * back with the change it describes. It works with both database clients:
 * tenant transactions (RLS lets salon_app append entries for its own tenant
 * only) and system transactions (sign-in, onboarding, platform actions).
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(tx: Prisma.TransactionClient, entry: AuditEntryInput): Promise<void> {
    const context = RequestContext.current();
    const principal = context?.principal;
    const actor =
      entry.actor !== undefined
        ? entry.actor
        : principal?.service
          ? // The platform acting for no user (the public booking page): named, no user id.
            { userId: null, fullName: principal.fullName, email: null }
          : principal
            ? { userId: principal.userId, fullName: principal.fullName, email: principal.email }
            : null;

    await tx.auditLog.create({
      data: {
        tenantId: entry.tenantId !== undefined ? entry.tenantId : (principal?.tenantId ?? null),
        actorUserId: actor?.userId ?? null,
        actorName: actor?.fullName ?? null,
        actorEmail: actor?.email ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        before: jsonOrNull(entry.before),
        after: jsonOrNull(entry.after),
        metadata: jsonOrNull(entry.metadata),
        requestId: context?.requestId ?? null,
        ipAddress: context?.ip?.slice(0, 45) ?? null,
        userAgent: context?.userAgent ?? null,
      },
    });
  }

  /** The current tenant's audit log, newest first, keyset-paginated. */
  list(query: ListAuditLogsQuery): Promise<CursorPaginatedResult<AuditLogEntry>> {
    const cursor = query.cursor ? TimeIdCursor.decode(query.cursor) : undefined;
    if (cursor === null) throw new BadRequestException('Invalid cursor');

    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const where: Prisma.AuditLogWhereInput = {
        tenantId,
        ...(query.action ? { action: query.action } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
        ...(query.entityId ? { entityId: query.entityId } : {}),
        ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
        ...(query.from || query.to
          ? {
              createdAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lt: new Date(query.to) } : {}),
              },
            }
          : {}),
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      };
      const rows = await tx.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      const nextCursor =
        rows.length > query.limit && last ? TimeIdCursor.encode(last.createdAt, last.id) : null;
      return new CursorPaginatedResult(page.map(toAuditLogEntry), {
        limit: query.limit,
        nextCursor,
      });
    });
  }
}

export function toAuditLogEntry(row: AuditLog): AuditLogEntry {
  return {
    id: row.id,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    actor: { userId: row.actorUserId, name: row.actorName, email: row.actorEmail },
    before: row.before ?? null,
    after: row.after ?? null,
    metadata: row.metadata ?? null,
    requestId: row.requestId,
    ipAddress: row.ipAddress,
    createdAt: row.createdAt.toISOString(),
  };
}
