import { createHash } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';

export const IDEMPOTENCY_HEADER = 'idempotency-key';
/** Swagger header doc for endpoints that take an Idempotency-Key. */
export const IDEMPOTENCY_DOC = {
  name: 'Idempotency-Key',
  required: true,
  description:
    'Unique per attempt (8–100 of A–Z a–z 0–9 _ . : -). A retry with the same key and body ' +
    'returns the first result; the same key with another body is 422 IDEMPOTENCY_KEY_REUSED.',
} as const;

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,100}$/;

export interface IdempotentOutcome<T> {
  value: T;
  /** True when the key was seen before: nothing new happened. */
  replayed: boolean;
}

/**
 * Makes money-moving requests safe to retry (docs/11 "Concurrency and
 * idempotency", ADR-014). The client sends an `Idempotency-Key` header,
 * unique per intended action. The first request does the work and records
 * the key in the same transaction; a retry with the same key and body gets
 * the original result back, and the same key with a different body is
 * refused (422 IDEMPOTENCY_KEY_REUSED).
 *
 * Two copies racing each other: the second waits on the first's key row and
 * then fails its insert; its transaction (numbers, payments) rolls back and
 * it answers with the first one's result.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async execute<T>(
    request: { scope: string; key: string | undefined; body: unknown },
    work: (tx: TenantTransaction) => Promise<{ entityId: string; value: T }>,
    replay: (entityId: string) => Promise<T>,
  ): Promise<IdempotentOutcome<T>> {
    const key = request.key?.trim();
    if (!key || !KEY_PATTERN.test(key)) {
      throw new BadRequestException(
        'Send an Idempotency-Key header (8–100 letters, digits, "-", "_", ".", ":") with this request',
      );
    }
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ scope: request.scope, body: request.body }))
      .digest('hex');

    try {
      const outcome = await this.prisma.withCurrentTenant(async (tx) => {
        const seen = await this.find(tx, key, request.scope, requestHash);
        if (seen) return { entityId: seen, value: undefined, replayed: true as const };
        const { entityId, value } = await work(tx);
        await tx.idempotencyKey.create({
          data: {
            tenantId: RequestContext.requireTenantId(),
            key,
            scope: request.scope,
            requestHash,
            entityId,
          },
        });
        return { entityId, value, replayed: false as const };
      });
      if (outcome.replayed) return { value: await replay(outcome.entityId), replayed: true };
      return { value: outcome.value, replayed: false };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // A copy of this request committed first (or the work hit an unrelated
      // unique constraint: then the key is unknown and the error stands).
      const seen = await this.prisma.withCurrentTenant((tx) =>
        this.find(tx, key, request.scope, requestHash),
      );
      if (!seen) throw error;
      return { value: await replay(seen), replayed: true };
    }
  }

  private async find(
    tx: TenantTransaction,
    key: string,
    scope: string,
    requestHash: string,
  ): Promise<string | null> {
    const row = await tx.idempotencyKey.findUnique({
      where: { tenantId_key: { tenantId: RequestContext.requireTenantId(), key } },
    });
    if (!row) return null;
    if (row.scope !== scope || row.requestHash !== requestHash) {
      throw businessRule(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different request',
      );
    }
    return row.entityId;
  }
}
