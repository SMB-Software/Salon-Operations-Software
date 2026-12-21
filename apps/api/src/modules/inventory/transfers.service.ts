import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { localDate } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { DocumentSequencesService } from '../sales/document-sequences.service.js';
import { IdempotencyService } from '../sales/idempotency.service.js';
import { formatDocumentNumber } from '../sales/numbering.js';
import type {
  CancelDocumentDto,
  CreateTransferDto,
  ListTransfersQuery,
  StockTransferResponseDto,
} from './dto/inventory.dto.js';
import { PRODUCT_SUMMARY, qty, toBatch, toSummary } from './inventory.mapper.js';
import { ProductsService } from './products.service.js';
import { StockLedgerService } from './stock-ledger.service.js';

type Tx = TenantTransaction;

export const TRANSFER_PREFIX = 'TRF';

const TRANSFER_INCLUDE = {
  fromBranch: { select: { id: true, name: true } },
  toBranch: { select: { id: true, name: true } },
  items: {
    include: {
      product: PRODUCT_SUMMARY,
      batch: { select: { id: true, batchNumber: true, expiresOn: true } },
    },
    orderBy: { sortOrder: 'asc' },
  },
} as const satisfies Prisma.StockTransferInclude;

type TransferRow = Prisma.StockTransferGetPayload<{ include: typeof TRANSFER_INCLUDE }>;

/**
 * Stock transfers between branches (BR-I2). Sending takes the stock out of
 * the source at once (TRANSFER_OUT); it is in transit until the destination
 * receives it (TRANSFER_IN there), or the sender cancels and it comes back
 * (TRANSFER_IN at the source). Numbered at the source (TRF-MAIN-000001).
 */
@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly products: ProductsService,
    private readonly ledger: StockLedgerService,
    private readonly sequences: DocumentSequencesService,
    private readonly idempotency: IdempotencyService,
  ) {}

  list(query: ListTransfersQuery): Promise<PaginatedResult<StockTransferResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
      const allowed = RequestContext.branchFilter();
      const scope = query.branchId ? [query.branchId] : allowed;
      const term = query.search?.trim();
      const where: Prisma.StockTransferWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(scope
          ? { OR: [{ fromBranchId: { in: [...scope] } }, { toBranchId: { in: [...scope] } }] }
          : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(term ? { number: { contains: term, mode: 'insensitive' } } : {}),
      };
      const rows = await tx.stockTransfer.findMany({
        where,
        include: TRANSFER_INCLUDE,
        orderBy: [{ sentAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.stockTransfer.count({ where });
      return PaginatedResult.of(rows.map(toTransferDto), total, query);
    });
  }

  get(id: string): Promise<StockTransferResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toTransferDto(await this.find(tx, id)));
  }

  /** Every active branch of the business: where stock can be sent. */
  destinations(): Promise<{ id: string; name: string; code: string }[]> {
    return this.prisma.withCurrentTenant(async (tx) =>
      (await this.branches.options(tx, RequestContext.requireTenantId(), 'ALL')).map((b) => ({
        id: b.id,
        name: b.name,
        code: b.code,
      })),
    );
  }

  /** Sends stock from a branch the user works at to another branch. */
  send(dto: CreateTransferDto, key: string | undefined): Promise<StockTransferResponseDto> {
    return this.idempotency
      .execute(
        { scope: 'stock.transfer', key, body: dto },
        async (tx) => {
          const row = await this.write(tx, dto);
          return { entityId: row.id, value: toTransferDto(row) };
        },
        (id) => this.get(id),
      )
      .then((outcome) => outcome.value);
  }

  /** The destination takes the goods in. */
  receive(id: string): Promise<StockTransferResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const transfer = await this.lockInTransit(tx, id);
      if (!RequestContext.canAccessBranch(transfer.toBranchId)) {
        throw new ForbiddenException('Only the receiving branch can receive this transfer');
      }
      const branch = await this.branches.requireAccessible(tx, transfer.toBranchId);
      await this.putBack(tx, transfer, branch.id, localDate(new Date(), branch.effectiveTimezone));
      const principal = RequestContext.requirePrincipal();
      await tx.stockTransfer.update({
        where: { id },
        data: {
          status: 'RECEIVED',
          receivedAt: new Date(),
          receivedById: principal.userId,
          receivedByName: principal.fullName,
        },
      });
      await this.audit.record(tx, {
        action: 'stock.transfer-received',
        entityType: 'stock-transfer',
        entityId: id,
        before: { status: 'IN_TRANSIT' },
        after: { status: 'RECEIVED' },
        metadata: { number: transfer.number },
      });
      return toTransferDto(await this.find(tx, id));
    });
  }

  /** The sender calls it back: the goods return to the source. */
  cancel(id: string, dto: CancelDocumentDto): Promise<StockTransferResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const transfer = await this.lockInTransit(tx, id);
      if (!RequestContext.canAccessBranch(transfer.fromBranchId)) {
        throw new ForbiddenException('Only the sending branch can cancel this transfer');
      }
      const branch = await this.branches.requireAccessible(tx, transfer.fromBranchId);
      await this.putBack(tx, transfer, branch.id, localDate(new Date(), branch.effectiveTimezone));
      await tx.stockTransfer.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelledByName: RequestContext.requirePrincipal().fullName,
          cancelReason: dto.reason,
        },
      });
      await this.audit.record(tx, {
        action: 'stock.transfer-cancelled',
        entityType: 'stock-transfer',
        entityId: id,
        before: { status: 'IN_TRANSIT' },
        after: { status: 'CANCELLED', reason: dto.reason },
        metadata: { number: transfer.number },
      });
      return toTransferDto(await this.find(tx, id));
    });
  }

  private async write(tx: Tx, dto: CreateTransferDto): Promise<TransferRow> {
    if (dto.fromBranchId === dto.toBranchId) {
      throw businessRule('SAME_BRANCH', 'Send stock to another branch');
    }
    const from = await this.branches.requireAccessible(tx, dto.fromBranchId);
    const tenantId = RequestContext.requireTenantId();
    const to = await tx.branch.findFirst({
      where: { id: dto.toBranchId, tenantId, deletedAt: null, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!to) throw businessRule('UNKNOWN_BRANCH', 'Choose an active branch to send to');

    const seen = new Set<string>();
    for (const line of dto.lines) {
      const key = `${line.productId}:${line.batchId ?? ''}`;
      if (seen.has(key))
        throw businessRule('DUPLICATE_PRODUCT', 'List each product (and batch) once');
      seen.add(key);
    }
    const products = await this.products.require(
      tx,
      dto.lines.map((l) => l.productId),
    );
    const batchIds = dto.lines.flatMap((l) => (l.batchId ? [l.batchId] : []));
    if (batchIds.length) {
      const batches = await tx.productBatch.findMany({
        where: { tenantId, id: { in: batchIds } },
        select: { id: true, productId: true },
      });
      const owner = new Map(batches.map((b) => [b.id, b.productId]));
      for (const line of dto.lines) {
        if (line.batchId && owner.get(line.batchId) !== line.productId) {
          throw businessRule('UNKNOWN_BATCH', 'This batch is not one of the product’s');
        }
      }
    }

    await this.ledger.lock(
      tx,
      from.id,
      dto.lines.map((l) => l.productId),
    );
    const allowNegative = await this.ledger.allowNegative(tx);
    const businessDate = localDate(new Date(), from.effectiveTimezone);
    const principal = RequestContext.requirePrincipal();
    const sequenceNumber = await this.sequences.next(tx, from.id, 'STOCK_TRANSFER');
    const transfer = await tx.stockTransfer.create({
      data: {
        tenantId,
        fromBranchId: from.id,
        toBranchId: to.id,
        sequenceNumber,
        number: formatDocumentNumber(TRANSFER_PREFIX, from.code, sequenceNumber),
        notes: dto.notes ?? null,
        sentById: principal.userId,
        sentByName: principal.fullName,
      },
    });
    let sortOrder = 0;
    for (const line of dto.lines) {
      const parts = await this.ledger.takeOut(tx, {
        branchId: from.id,
        product: products.get(line.productId)!,
        quantity: line.quantity,
        type: 'TRANSFER_OUT',
        batchId: line.batchId ?? null,
        refs: { transferId: transfer.id },
        note: dto.notes,
        businessDate,
        allowNegative,
      });
      // One line per batch taken, so the destination receives the same batches.
      await tx.stockTransferItem.createMany({
        data: parts.map((part) => ({
          tenantId,
          transferId: transfer.id,
          productId: line.productId,
          batchId: part.batchId,
          quantity: part.quantity,
          sortOrder: sortOrder++,
        })),
      });
    }
    await this.audit.record(tx, {
      action: 'stock.transfer-sent',
      entityType: 'stock-transfer',
      entityId: transfer.id,
      after: {
        number: transfer.number,
        toBranchId: to.id,
        lines: dto.lines.map((l) => ({
          product: products.get(l.productId)!.name,
          quantity: l.quantity,
        })),
      },
      metadata: { branchId: from.id },
    });
    return this.find(tx, transfer.id);
  }

  /** Books the transfer's goods into a branch (the destination, or back at the source). */
  private async putBack(
    tx: Tx,
    transfer: TransferRow,
    branchId: string,
    businessDate: string,
  ): Promise<void> {
    const products = await this.products.require(
      tx,
      transfer.items.map((i) => i.productId),
    );
    await this.ledger.lock(
      tx,
      branchId,
      transfer.items.map((i) => i.productId),
    );
    for (const item of transfer.items) {
      await this.ledger.move(tx, {
        branchId,
        productId: item.productId,
        batchId: item.batchId,
        type: 'TRANSFER_IN',
        quantity: qty(item.quantity),
        unitCost: products.get(item.productId)!.costPrice,
        refs: { transferId: transfer.id },
        businessDate,
      });
    }
  }

  /** The transfer, locked, while it is in transit (409 TRANSFER_NOT_IN_TRANSIT otherwise). */
  private async lockInTransit(tx: Tx, id: string): Promise<TransferRow> {
    await tx.$queryRaw`SELECT id FROM stock_transfers
      WHERE id = ${id}::uuid AND tenant_id = ${RequestContext.requireTenantId()}::uuid FOR UPDATE`;
    const transfer = await this.find(tx, id);
    if (transfer.status !== 'IN_TRANSIT') {
      throw conflict(
        'TRANSFER_NOT_IN_TRANSIT',
        `This transfer is already ${transfer.status.toLowerCase().replace('_', ' ')}`,
      );
    }
    return transfer;
  }

  /** Visible to users of either branch. */
  private async find(tx: Tx, id: string): Promise<TransferRow> {
    const row = await tx.stockTransfer.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: TRANSFER_INCLUDE,
    });
    if (
      !row ||
      (!RequestContext.canAccessBranch(row.fromBranchId) &&
        !RequestContext.canAccessBranch(row.toBranchId))
    ) {
      throw new NotFoundException('Stock transfer not found');
    }
    return row;
  }
}

export function toTransferDto(row: TransferRow): StockTransferResponseDto {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    fromBranch: row.fromBranch,
    toBranch: row.toBranch,
    notes: row.notes,
    lines: row.items.map((i) => ({
      id: i.id,
      product: toSummary(i.product),
      batch: toBatch(i.batch),
      quantity: qty(i.quantity),
    })),
    sentByName: row.sentByName,
    sentAt: row.sentAt.toISOString(),
    receivedByName: row.receivedByName,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
  };
}
