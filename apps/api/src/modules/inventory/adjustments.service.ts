import { Injectable, NotFoundException } from '@nestjs/common';
import { fromMilli, localDate, toMilli } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { DocumentSequencesService } from '../sales/document-sequences.service.js';
import { IdempotencyService } from '../sales/idempotency.service.js';
import { formatDocumentNumber } from '../sales/numbering.js';
import type {
  AdjustmentLineDto,
  CreateAdjustmentDto,
  ListAdjustmentsQuery,
  StockAdjustmentResponseDto,
} from './dto/inventory.dto.js';
import { PRODUCT_SUMMARY, qty, toBatch, toSummary } from './inventory.mapper.js';
import { ProductsService } from './products.service.js';
import { StockLedgerService } from './stock-ledger.service.js';

type Tx = TenantTransaction;

export const ADJUSTMENT_PREFIX = 'ADJ';

const ADJUSTMENT_INCLUDE = {
  branch: { select: { id: true, name: true } },
  movements: {
    include: {
      product: PRODUCT_SUMMARY,
      batch: { select: { id: true, batchNumber: true, expiresOn: true } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.StockAdjustmentInclude;

type AdjustmentRow = Prisma.StockAdjustmentGetPayload<{ include: typeof ADJUSTMENT_INCLUDE }>;

/**
 * Stock adjustments (BR-I2): counts, damage, expiry, loss, internal use,
 * opening stock... each with a reason, numbered per branch (ADJ-MAIN-000001),
 * immutable and audited. A count gives what is on the shelf and the change
 * is worked out; a count is never refused by the negative stock policy.
 */
@Injectable()
export class AdjustmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly products: ProductsService,
    private readonly ledger: StockLedgerService,
    private readonly sequences: DocumentSequencesService,
    private readonly idempotency: IdempotencyService,
  ) {}

  list(query: ListAdjustmentsQuery): Promise<PaginatedResult<StockAdjustmentResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
      const allowed = RequestContext.branchFilter();
      const term = query.search?.trim();
      const where: Prisma.StockAdjustmentWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.branchId
          ? { branchId: query.branchId }
          : allowed
            ? { branchId: { in: [...allowed] } }
            : {}),
        ...(term ? { number: { contains: term, mode: 'insensitive' } } : {}),
      };
      const rows = await tx.stockAdjustment.findMany({
        where,
        include: ADJUSTMENT_INCLUDE,
        orderBy: [{ createdAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.stockAdjustment.count({ where });
      return PaginatedResult.of(rows.map(toAdjustmentDto), total, query);
    });
  }

  get(id: string): Promise<StockAdjustmentResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toAdjustmentDto(await this.find(tx, id)));
  }

  create(dto: CreateAdjustmentDto, key: string | undefined): Promise<StockAdjustmentResponseDto> {
    return this.idempotency
      .execute(
        { scope: 'stock.adjust', key, body: dto },
        async (tx) => {
          const row = await this.adjust(tx, dto);
          return { entityId: row.id, value: toAdjustmentDto(row) };
        },
        (id) => this.get(id),
      )
      .then((outcome) => outcome.value);
  }

  private async adjust(tx: Tx, dto: CreateAdjustmentDto): Promise<AdjustmentRow> {
    const branch = await this.branches.requireAccessible(tx, dto.branchId);
    const counting = dto.reason === 'COUNT';
    const seen = new Set<string>();
    for (const line of dto.lines) {
      checkLine(line, counting);
      const key = `${line.productId}:${line.batchId ?? ''}`;
      if (seen.has(key))
        throw businessRule('DUPLICATE_PRODUCT', 'List each product (and batch) once');
      seen.add(key);
    }
    const products = await this.products.require(
      tx,
      dto.lines.map((l) => l.productId),
    );
    await this.checkBatches(tx, dto.lines);
    await this.ledger.lock(
      tx,
      branch.id,
      dto.lines.map((l) => l.productId),
    );

    // Work out each change against what the branch (or batch) holds now.
    const changes: { line: AdjustmentLineDto; delta: bigint }[] = [];
    for (const line of dto.lines) {
      let delta: bigint;
      if (counting) {
        const held = line.batchId
          ? ((await this.ledger.batchStock(tx, branch.id, line.productId)).find(
              (b) => b.id === line.batchId,
            )?.quantity ?? '0')
          : await this.ledger.balance(tx, branch.id, line.productId);
        delta = toMilli(line.countedQuantity!) - toMilli(held);
      } else {
        delta = toMilli(line.quantity!);
      }
      if (delta !== 0n) changes.push({ line, delta });
    }
    if (!changes.length) {
      throw businessRule('NO_CHANGE', 'The count matches what the system holds: nothing to adjust');
    }

    const allowNegative = counting || (await this.ledger.allowNegative(tx));
    const businessDate = localDate(new Date(), branch.effectiveTimezone);
    const principal = RequestContext.requirePrincipal();
    const sequenceNumber = await this.sequences.next(tx, branch.id, 'STOCK_ADJUSTMENT');
    const adjustment = await tx.stockAdjustment.create({
      data: {
        tenantId: RequestContext.requireTenantId(),
        branchId: branch.id,
        sequenceNumber,
        number: formatDocumentNumber(ADJUSTMENT_PREFIX, branch.code, sequenceNumber),
        reason: dto.reason,
        note: dto.note ?? null,
        businessDate: dateColumn(businessDate),
        createdById: principal.userId,
        createdByName: principal.fullName,
      },
    });
    const refs = { adjustmentId: adjustment.id };
    for (const { line, delta } of changes) {
      const product = products.get(line.productId)!;
      if (delta > 0n) {
        await this.ledger.move(tx, {
          branchId: branch.id,
          productId: product.id,
          batchId: line.batchId ?? null,
          type: 'ADJUSTMENT',
          quantity: fromMilli(delta),
          unitCost: product.costPrice,
          refs,
          note: dto.note,
          businessDate,
        });
      } else {
        await this.ledger.takeOut(tx, {
          branchId: branch.id,
          product,
          quantity: fromMilli(-delta),
          type: 'ADJUSTMENT',
          batchId: line.batchId ?? null,
          refs,
          note: dto.note,
          businessDate,
          allowNegative,
        });
      }
    }
    await this.audit.record(tx, {
      action: 'stock.adjusted',
      entityType: 'stock-adjustment',
      entityId: adjustment.id,
      after: {
        number: adjustment.number,
        reason: dto.reason,
        lines: changes.map(({ line, delta }) => ({
          product: products.get(line.productId)!.name,
          batchId: line.batchId ?? null,
          change: fromMilli(delta),
        })),
      },
      metadata: { branchId: branch.id },
    });
    return this.find(tx, adjustment.id);
  }

  /** A batch given must be one of the product's. */
  private async checkBatches(tx: Tx, lines: readonly AdjustmentLineDto[]): Promise<void> {
    const withBatch = lines.filter((l) => l.batchId);
    if (!withBatch.length) return;
    const batches = await tx.productBatch.findMany({
      where: {
        tenantId: RequestContext.requireTenantId(),
        id: { in: withBatch.map((l) => l.batchId!) },
      },
      select: { id: true, productId: true },
    });
    const owner = new Map(batches.map((b) => [b.id, b.productId]));
    for (const line of withBatch) {
      if (owner.get(line.batchId!) !== line.productId) {
        throw businessRule('UNKNOWN_BATCH', 'This batch is not one of the product’s');
      }
    }
  }

  private async find(tx: Tx, id: string): Promise<AdjustmentRow> {
    const row = await tx.stockAdjustment.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: ADJUSTMENT_INCLUDE,
    });
    if (!row || !RequestContext.canAccessBranch(row.branchId)) {
      throw new NotFoundException('Stock adjustment not found');
    }
    return row;
  }
}

function checkLine(line: AdjustmentLineDto, counting: boolean): void {
  if (counting) {
    if (line.countedQuantity === undefined || line.quantity !== undefined) {
      throw businessRule(
        'ADJUSTMENT_QUANTITY',
        'A count gives what is on the shelf (countedQuantity), not a change',
      );
    }
    return;
  }
  if (line.quantity === undefined || line.countedQuantity !== undefined) {
    throw businessRule(
      'ADJUSTMENT_QUANTITY',
      'Give the change (quantity, e.g. -2); only a count gives countedQuantity',
    );
  }
  if (toMilli(line.quantity) === 0n) {
    throw businessRule('ADJUSTMENT_QUANTITY', 'A change of 0 adjusts nothing');
  }
}

export function toAdjustmentDto(row: AdjustmentRow): StockAdjustmentResponseDto {
  return {
    id: row.id,
    number: row.number,
    branch: row.branch,
    reason: row.reason,
    note: row.note,
    businessDate: fromDateColumn(row.businessDate),
    lines: row.movements.map((m) => ({
      product: toSummary(m.product),
      batch: toBatch(m.batch),
      quantity: qty(m.quantity),
      balanceAfter: qty(m.balanceAfter),
    })),
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
  };
}
