import type { ProductSummary, StockBatch, StockDocumentType } from '@salon/shared';
import { fromDateColumn } from '../../common/validation/operations.validators.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { StockMovementResponseDto } from './dto/inventory.dto.js';

/** Up to 3 decimals, no trailing zeros ("2", "0.5", "-1.25"). */
export const qty = (value: Prisma.Decimal | null | undefined): string =>
  value ? value.toFixed(3).replace(/\.?0+$/, '') || '0' : '0';

export const money = (value: Prisma.Decimal): string => value.toFixed(2);

export const PRODUCT_SUMMARY = {
  select: { id: true, name: true, sku: true, unit: true },
} as const;

export const toSummary = (p: {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
}): ProductSummary => ({ id: p.id, name: p.name, sku: p.sku, unit: p.unit });

export const toBatch = (
  b: { id: string; batchNumber: string; expiresOn: Date | null } | null,
): StockBatch | null =>
  b
    ? {
        id: b.id,
        batchNumber: b.batchNumber,
        expiresOn: b.expiresOn ? fromDateColumn(b.expiresOn) : null,
      }
    : null;

export const MOVEMENT_INCLUDE = {
  product: PRODUCT_SUMMARY,
  branch: { select: { id: true, name: true } },
  batch: { select: { id: true, batchNumber: true, expiresOn: true } },
  goodsReceipt: { select: { id: true, number: true } },
  adjustment: { select: { id: true, number: true, reason: true } },
  transfer: { select: { id: true, number: true } },
  invoice: { select: { id: true, number: true } },
  creditNote: { select: { id: true, number: true } },
} as const satisfies Prisma.StockMovementInclude;

export type MovementRow = Prisma.StockMovementGetPayload<{ include: typeof MOVEMENT_INCLUDE }>;

function documentOf(
  row: MovementRow,
): { type: StockDocumentType; id: string; number: string } | null {
  if (row.creditNote) return { type: 'CREDIT_NOTE', ...row.creditNote };
  if (row.invoice) return { type: 'INVOICE', ...row.invoice };
  if (row.goodsReceipt) return { type: 'GOODS_RECEIPT', ...row.goodsReceipt };
  if (row.adjustment) {
    return { type: 'STOCK_ADJUSTMENT', id: row.adjustment.id, number: row.adjustment.number };
  }
  if (row.transfer) return { type: 'STOCK_TRANSFER', ...row.transfer };
  return null;
}

export function toMovementDto(row: MovementRow): StockMovementResponseDto {
  return {
    id: row.id,
    type: row.type,
    product: toSummary(row.product),
    branch: row.branch,
    batch: toBatch(row.batch),
    quantity: qty(row.quantity),
    balanceAfter: qty(row.balanceAfter),
    unitCost: row.unitCost ? money(row.unitCost) : null,
    document: documentOf(row),
    reason: row.adjustment?.reason ?? null,
    note: row.note,
    businessDate: fromDateColumn(row.businessDate),
    actorName: row.actorName,
    createdAt: row.createdAt.toISOString(),
  };
}
