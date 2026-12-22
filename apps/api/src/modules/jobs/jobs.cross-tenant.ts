import { Injectable } from '@nestjs/common';
import { SystemPrismaService } from '../../database/system-prisma.service.js';

/** An outbox event as the relay sees it. */
export interface PendingOutboxEvent {
  id: string;
  tenantId: string;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  createdAt: Date;
}

/**
 * The worker's cross-business reads (ADR-022), on the system connection
 * (salon_system bypasses row-level security). This file is one of the few
 * places allowed to use it (apps/api/eslint.config.js: `*.cross-tenant.ts`).
 * Its grants are narrow (Phase 8 migration): it relays and prunes the outbox
 * and lists active businesses. It never changes business data: each job then
 * works inside one business through PrismaService.withTenant().
 */
@Injectable()
export class JobsCrossTenant {
  constructor(private readonly system: SystemPrismaService) {}

  /** Businesses that are open (suspended and closed ones get no automated work). */
  async activeTenantIds(): Promise<string[]> {
    const rows = await this.system.tenant.findMany({
      where: { status: 'ACTIVE', deletedAt: null },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  /**
   * Claims up to `limit` due, undispatched events (rows locked, others'
   * claims skipped, so several workers can relay at once), hands them to
   * `relay`, and marks those it returns as dispatched; the others are
   * retried later with backoff. All in one transaction: a crash before commit
   * leaves every event to be relayed again (at least once).
   */
  async relayOutbox(
    limit: number,
    relay: (
      events: PendingOutboxEvent[],
    ) => Promise<{ dispatched: string[]; failed: Map<string, string> }>,
  ): Promise<number> {
    return this.system.transaction(
      async (tx) => {
        const events = await tx.$queryRaw<
          {
            id: string;
            tenant_id: string;
            type: string;
            payload: Record<string, unknown>;
            attempts: number;
            created_at: Date;
          }[]
        >`SELECT id, tenant_id, type, payload, attempts, created_at
            FROM outbox_events
           WHERE dispatched_at IS NULL AND available_at <= now()
           ORDER BY available_at, id
           LIMIT ${limit}
           FOR UPDATE SKIP LOCKED`;
        if (!events.length) return 0;
        const { dispatched, failed } = await relay(
          events.map((e) => ({
            id: e.id,
            tenantId: e.tenant_id,
            type: e.type,
            payload: e.payload,
            attempts: e.attempts,
            createdAt: e.created_at,
          })),
        );
        if (dispatched.length) {
          await tx.outboxEvent.updateMany({
            where: { id: { in: dispatched } },
            data: { dispatchedAt: new Date() },
          });
        }
        for (const [id, error] of failed) {
          const event = events.find((e) => e.id === id)!;
          // 5 s, 10 s, 20 s ... capped at 10 minutes.
          const delayMs = Math.min(5_000 * 2 ** event.attempts, 600_000);
          await tx.outboxEvent.update({
            where: { id },
            data: {
              attempts: { increment: 1 },
              lastError: error.slice(0, 500),
              availableAt: new Date(Date.now() + delayMs),
            },
          });
        }
        return dispatched.length;
      },
      { timeoutMs: 30_000 },
    );
  }

  /** Deletes events relayed before `before` (the outbox is a queue, not an archive). */
  async pruneOutbox(before: Date): Promise<number> {
    const result = await this.system.outboxEvent.deleteMany({
      where: { dispatchedAt: { lt: before } },
    });
    return result.count;
  }
}
