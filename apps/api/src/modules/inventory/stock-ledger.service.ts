import { Injectable } from '@nestjs/common';
import { allocateFefo, type BatchStock, fromMilli, toMilli } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import type { TenantTransaction } from '../../database/prisma.service.js';
import { Prisma, type StockMovementType } from '../../generated/prisma/client.js';

type Tx = TenantTransaction;

/** What a movement refers to (the document that moved the stock). */
export interface MovementRefs {
  goodsReceiptId?: string;
  adjustmentId?: string;
  transferId?: string;
  invoiceId?: string;
  invoiceItemId?: string;
  creditNoteId?: string;
  reversesId?: string;
}

/** The product fields the ledger needs. */
export interface StockProduct {
  id: string;
  name: string;
  unit: string;
  trackBatches: boolean;
  costPrice: Prisma.Decimal | null;
}

export interface Movement {
  branchId: string;
  productId: string;
  batchId: string | null;
  type: StockMovementType;
  /** Signed decimal string. */
  quantity: string;
  unitCost: Prisma.Decimal | string | null;
  refs: MovementRefs;
  note?: string | null;
  businessDate: string;
}

/** Movement types the negative stock policy never refuses (a service is never blocked). */
const ALWAYS_ALLOWED: readonly StockMovementType[] = ['CONSUMPTION'];

/**
 * The stock ledger (BR-I2): the one place stock moves. Each movement first
 * moves the branch's balance (an upsert that locks the row until commit),
 * then writes the append-only movement row; the database sets its
 * balance_after and checks at commit that every balance equals the sum of
 * its movements (Phase 6 acceptance). Stock-outs of batch-tracked products
 * take the first expiry first (BR-I3). The negative stock policy is checked
 * here (422 INSUFFICIENT_STOCK) and again by the database.
 */
@Injectable()
export class StockLedgerService {
  /** Whether the business lets sales, adjustments and transfers go below zero. */
  async allowNegative(tx: Tx): Promise<boolean> {
    const row = await tx.inventorySetting.findUnique({
      where: { tenantId: RequestContext.requireTenantId() },
    });
    return row?.allowNegativeStock ?? false;
  }

  /**
   * Locks the branch's balances of these products (creating empty ones), in
   * product order, so concurrent stock-outs of the same products wait for
   * each other instead of deadlocking. Returns each balance.
   */
  async lock(
    tx: Tx,
    branchId: string,
    productIds: readonly string[],
  ): Promise<Map<string, Prisma.Decimal>> {
    const tenantId = RequestContext.requireTenantId();
    const ids = [...new Set(productIds)].sort();
    if (!ids.length) return new Map();
    await tx.$executeRaw`INSERT INTO stock_balances
        (tenant_id, branch_id, product_id, quantity, created_at, updated_at)
      SELECT ${tenantId}::uuid, ${branchId}::uuid, p, 0, now(), now()
      FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS t(p, n) ORDER BY n
      ON CONFLICT DO NOTHING`;
    const rows = await tx.$queryRaw<{ product_id: string; quantity: Prisma.Decimal }[]>`
      SELECT product_id, quantity FROM stock_balances
      WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
        AND product_id = ANY(${ids}::uuid[])
      ORDER BY product_id FOR UPDATE`;
    return new Map(rows.map((r) => [r.product_id, new Prisma.Decimal(r.quantity)]));
  }

  /** Writes one movement: moves the balance, then appends the ledger row. */
  async move(tx: Tx, m: Movement): Promise<{ id: string; balanceAfter: Prisma.Decimal }> {
    const tenantId = RequestContext.requireTenantId();
    await tx.$executeRaw`INSERT INTO stock_balances
        (tenant_id, branch_id, product_id, quantity, created_at, updated_at)
      VALUES (${tenantId}::uuid, ${m.branchId}::uuid, ${m.productId}::uuid,
        ${m.quantity}::numeric, now(), now())
      ON CONFLICT (tenant_id, branch_id, product_id)
      DO UPDATE SET quantity = stock_balances.quantity + EXCLUDED.quantity, updated_at = now()`;
    const principal = RequestContext.principal();
    const row = await tx.stockMovement.create({
      data: {
        tenantId,
        branchId: m.branchId,
        productId: m.productId,
        batchId: m.batchId,
        type: m.type,
        quantity: m.quantity,
        unitCost: m.unitCost,
        ...m.refs,
        note: m.note ?? null,
        businessDate: dateColumn(m.businessDate),
        actorUserId: principal?.userId ?? null,
        actorName: principal?.fullName ?? null,
      },
      select: { id: true, balanceAfter: true },
    });
    return row;
  }

  /**
   * Takes `quantity` of a product from a branch: from the batch given, else
   * the first expiry first (batch-tracked products), else unbatched. Refused
   * (422 INSUFFICIENT_STOCK) when the branch is short and the policy forbids
   * it. Call `lock()` first when several products move together.
   */
  async takeOut(
    tx: Tx,
    out: {
      branchId: string;
      product: StockProduct;
      quantity: string;
      type: Extract<StockMovementType, 'SALE' | 'CONSUMPTION' | 'ADJUSTMENT' | 'TRANSFER_OUT'>;
      batchId?: string | null;
      refs: MovementRefs;
      note?: string | null;
      businessDate: string;
      allowNegative: boolean;
    },
  ): Promise<{ id: string; batchId: string | null; quantity: string }[]> {
    const needed = toMilli(out.quantity);
    const enforce = !out.allowNegative && !ALWAYS_ALLOWED.includes(out.type);
    if (enforce) {
      const held = await this.balance(tx, out.branchId, out.product.id);
      if (toMilli(held) < needed) throw short(out.product, held);
    }
    let parts: { batchId: string | null; quantity: string }[];
    if (out.batchId) {
      if (enforce) {
        const level = (await this.batchStock(tx, out.branchId, out.product.id)).find(
          (b) => b.id === out.batchId,
        );
        const left = level?.quantity ?? '0';
        if (toMilli(left) < needed) throw short(out.product, left, 'in this batch');
      }
      parts = [{ batchId: out.batchId, quantity: out.quantity }];
    } else if (out.product.trackBatches) {
      parts = allocateFefo(await this.batchStock(tx, out.branchId, out.product.id), out.quantity);
    } else {
      parts = [{ batchId: null, quantity: out.quantity }];
    }
    const written: { id: string; batchId: string | null; quantity: string }[] = [];
    for (const part of parts) {
      const row = await this.move(tx, {
        branchId: out.branchId,
        productId: out.product.id,
        batchId: part.batchId,
        type: out.type,
        quantity: fromMilli(-toMilli(part.quantity)),
        unitCost: out.product.costPrice,
        refs: out.refs,
        note: out.note,
        businessDate: out.businessDate,
      });
      written.push({ id: row.id, batchId: part.batchId, quantity: part.quantity });
    }
    return written;
  }

  /** The branch's balance of a product ("0" when it never had any). */
  async balance(tx: Tx, branchId: string, productId: string): Promise<string> {
    const row = await tx.stockBalance.findUnique({
      where: {
        tenantId_branchId_productId: {
          tenantId: RequestContext.requireTenantId(),
          branchId,
          productId,
        },
      },
      select: { quantity: true },
    });
    return row ? fromMilli(toMilli(row.quantity.toFixed(3))) : '0';
  }

  /** What is left of each batch of a product at a branch (batches with stock only). */
  async batchStock(
    tx: Tx,
    branchId: string,
    productId: string,
  ): Promise<(BatchStock & { batchNumber: string; receivedOn: string })[]> {
    const tenantId = RequestContext.requireTenantId();
    const sums = await tx.stockMovement.groupBy({
      by: ['batchId'],
      where: { tenantId, branchId, productId, batchId: { not: null } },
      _sum: { quantity: true },
    });
    const held = sums.filter((s) => s._sum.quantity?.greaterThan(0));
    if (!held.length) return [];
    const batches = await tx.productBatch.findMany({
      where: { tenantId, id: { in: held.map((s) => s.batchId!) } },
    });
    const byId = new Map(batches.map((b) => [b.id, b]));
    return held
      .map((s) => {
        const batch = byId.get(s.batchId!)!;
        return {
          id: batch.id,
          batchNumber: batch.batchNumber,
          expiresOn: batch.expiresOn ? fromDateColumn(batch.expiresOn) : null,
          receivedOn: fromDateColumn(batch.createdAt),
          quantity: fromMilli(toMilli(s._sum.quantity!.toFixed(3))),
        };
      })
      .sort(
        (a, b) =>
          (a.expiresOn ?? '9999-12-31').localeCompare(b.expiresOn ?? '9999-12-31') ||
          a.batchNumber.localeCompare(b.batchNumber),
      );
  }

  /**
   * The batch received under this number: found, or created with its expiry.
   * 422 BATCH_EXPIRY_MISMATCH when the number exists with another expiry.
   */
  async batchFor(
    tx: Tx,
    productId: string,
    batchNumber: string,
    expiresOn: string | null,
  ): Promise<string> {
    const tenantId = RequestContext.requireTenantId();
    const found = await tx.productBatch.findUnique({
      where: { tenantId_productId_batchNumber: { tenantId, productId, batchNumber } },
    });
    if (found) {
      const known = found.expiresOn ? fromDateColumn(found.expiresOn) : null;
      if (expiresOn !== null && known !== expiresOn) {
        throw businessRule(
          'BATCH_EXPIRY_MISMATCH',
          `Batch ${batchNumber} was received before with expiry ${known ?? 'none'}`,
        );
      }
      return found.id;
    }
    const created = await tx.productBatch.create({
      data: {
        tenantId,
        productId,
        batchNumber,
        expiresOn: expiresOn ? dateColumn(expiresOn) : null,
      },
    });
    return created.id;
  }
}

const short = (product: StockProduct, held: string, where = 'at this branch') =>
  businessRule(
    'INSUFFICIENT_STOCK',
    toMilli(held) > 0n
      ? `Only ${held} ${product.unit} of "${product.name}" left ${where}`
      : `No "${product.name}" left ${where}`,
  );
