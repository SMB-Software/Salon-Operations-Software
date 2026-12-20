import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import type { DocumentType, Prisma } from '../../generated/prisma/client.js';

/**
 * Gap-free document numbers per branch (G-8, BR-S2).
 *
 * `next()` increments the branch's counter with one upsert. The row stays
 * locked until the caller's transaction ends, so concurrent checkouts at a
 * branch take numbers one after another; if a transaction rolls back, its
 * increment rolls back too and the number is used by the next document.
 * Call it as late as possible in the transaction (after validation and
 * pricing) to keep the lock short.
 */
@Injectable()
export class DocumentSequencesService {
  async next(tx: Prisma.TransactionClient, branchId: string, type: DocumentType): Promise<number> {
    const tenantId = RequestContext.requireTenantId();
    const [row] = await tx.$queryRaw<{ last_number: number }[]>`
      INSERT INTO document_sequences (tenant_id, branch_id, document_type, last_number, updated_at)
      VALUES (${tenantId}::uuid, ${branchId}::uuid, ${type}::document_type, 1, now())
      ON CONFLICT (tenant_id, branch_id, document_type)
      DO UPDATE SET last_number = document_sequences.last_number + 1, updated_at = now()
      RETURNING last_number`;
    if (!row) throw new Error('Document sequence did not return a number');
    return row.last_number;
  }
}
