import { Injectable, NotFoundException } from '@nestjs/common';
import {
  RECEIVABLE_PO_STATUSES,
  fromMilli,
  lineCost,
  localDate,
  outstanding,
  receivedStatus,
  sumMoney,
  toMilli,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import type { Prisma, Product } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { DocumentSequencesService } from '../sales/document-sequences.service.js';
import { IdempotencyService } from '../sales/idempotency.service.js';
import { formatDocumentNumber } from '../sales/numbering.js';
import { SuppliersService } from '../suppliers/suppliers.service.js';
import type { CancelDocumentDto } from './dto/inventory.dto.js';
import type {
  CreateGoodsReceiptDto,
  CreatePurchaseOrderDto,
  GoodsReceiptResponseDto,
  ListGoodsReceiptsQuery,
  ListPurchaseOrdersQuery,
  PurchaseOrderLineDto,
  PurchaseOrderResponseDto,
  PurchaseOrderSummaryResponseDto,
  UpdatePurchaseOrderDto,
} from './dto/purchasing.dto.js';
import { PRODUCT_SUMMARY, money, qty, toBatch, toSummary } from './inventory.mapper.js';
import { ProductsService } from './products.service.js';
import { StockLedgerService } from './stock-ledger.service.js';

type Tx = TenantTransaction;

export const PURCHASE_ORDER_PREFIX = 'PO';
export const GOODS_RECEIPT_PREFIX = 'GRN';

const SUMMARY_INCLUDE = {
  branch: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
} as const satisfies Prisma.PurchaseOrderInclude;

const ORDER_INCLUDE = {
  ...SUMMARY_INCLUDE,
  items: { include: { product: PRODUCT_SUMMARY }, orderBy: { sortOrder: 'asc' } },
  receipts: {
    select: { id: true, number: true, receivedOn: true, total: true },
    orderBy: { createdAt: 'asc' },
  },
} as const satisfies Prisma.PurchaseOrderInclude;

const RECEIPT_INCLUDE = {
  branch: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
  purchaseOrder: { select: { id: true, number: true } },
  items: {
    include: {
      product: PRODUCT_SUMMARY,
      batch: { select: { id: true, batchNumber: true, expiresOn: true } },
    },
    orderBy: { sortOrder: 'asc' },
  },
} as const satisfies Prisma.GoodsReceiptInclude;

type SummaryRow = Prisma.PurchaseOrderGetPayload<{ include: typeof SUMMARY_INCLUDE }>;
type OrderRow = Prisma.PurchaseOrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
type ReceiptRow = Prisma.GoodsReceiptGetPayload<{ include: typeof RECEIPT_INCLUDE }>;

/**
 * Buying stock (BR-I3). A purchase order is drafted, ordered from a
 * supplier and filled by goods receipts, partial deliveries included; an
 * order that will not be completed is closed, one never delivered is
 * cancelled. Receipts (with or without an order) are what put stock in: each
 * line is a RECEIPT movement at its cost, with its batch for batch-tracked
 * products, and the product's cost price follows the latest receipt.
 */
@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly suppliers: SuppliersService,
    private readonly products: ProductsService,
    private readonly ledger: StockLedgerService,
    private readonly sequences: DocumentSequencesService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ---------------------------------------------------------------------------
  // Purchase orders
  // ---------------------------------------------------------------------------

  listOrders(
    query: ListPurchaseOrdersQuery,
  ): Promise<PaginatedResult<PurchaseOrderSummaryResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
      const allowed = RequestContext.branchFilter();
      const term = query.search?.trim();
      const where: Prisma.PurchaseOrderWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.branchId
          ? { branchId: query.branchId }
          : allowed
            ? { branchId: { in: [...allowed] } }
            : {}),
        ...(query.supplierId ? { supplierId: query.supplierId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(term
          ? {
              OR: [
                { number: { contains: term, mode: 'insensitive' } },
                { supplier: { name: { contains: term, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const rows = await tx.purchaseOrder.findMany({
        where,
        include: SUMMARY_INCLUDE,
        orderBy: [{ createdAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.purchaseOrder.count({ where });
      return PaginatedResult.of(rows.map(toSummaryDto), total, query);
    });
  }

  getOrder(id: string): Promise<PurchaseOrderResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toOrderDto(await this.findOrder(tx, id)));
  }

  /** A draft, numbered now (PO-MAIN-000001). */
  createOrder(dto: CreatePurchaseOrderDto): Promise<PurchaseOrderResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, dto.branchId);
      const supplier = await this.suppliers.forOrder(tx, dto.supplierId);
      const lines = await this.priceLines(tx, dto.lines);
      const tenantId = RequestContext.requireTenantId();
      const principal = RequestContext.requirePrincipal();
      const sequenceNumber = await this.sequences.next(tx, branch.id, 'PURCHASE_ORDER');
      const order = await tx.purchaseOrder.create({
        data: {
          tenantId,
          branchId: branch.id,
          supplierId: supplier.id,
          sequenceNumber,
          number: formatDocumentNumber(PURCHASE_ORDER_PREFIX, branch.code, sequenceNumber),
          expectedOn: dto.expectedOn ? dateColumn(dto.expectedOn) : null,
          notes: dto.notes ?? null,
          total: sumMoney(lines.map((l) => l.lineTotal)),
          createdById: principal.userId,
          createdByName: principal.fullName,
        },
      });
      await tx.purchaseOrderItem.createMany({
        data: lines.map((l, index) => ({
          tenantId,
          purchaseOrderId: order.id,
          sortOrder: index,
          ...l,
        })),
      });
      await this.audit.record(tx, {
        action: 'purchase-order.created',
        entityType: 'purchase-order',
        entityId: order.id,
        after: { number: order.number, supplier: supplier.name, total: money(order.total) },
        metadata: { branchId: branch.id },
      });
      return toOrderDto(await this.findOrder(tx, order.id));
    });
  }

  /** Changes a draft (409 PO_NOT_DRAFT once ordered). */
  updateOrder(id: string, dto: UpdatePurchaseOrderDto): Promise<PurchaseOrderResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.lockOrder(tx, id);
      if (before.status !== 'DRAFT') {
        throw conflict('PO_NOT_DRAFT', 'Only a draft order can be changed');
      }
      const supplier = dto.supplierId ? await this.suppliers.forOrder(tx, dto.supplierId) : null;
      const tenantId = RequestContext.requireTenantId();
      let total: string | undefined;
      if (dto.lines) {
        const lines = await this.priceLines(tx, dto.lines);
        await tx.purchaseOrderItem.deleteMany({ where: { tenantId, purchaseOrderId: id } });
        await tx.purchaseOrderItem.createMany({
          data: lines.map((l, index) => ({
            tenantId,
            purchaseOrderId: id,
            sortOrder: index,
            ...l,
          })),
        });
        total = sumMoney(lines.map((l) => l.lineTotal));
      }
      await tx.purchaseOrder.update({
        where: { id },
        data: {
          ...(supplier ? { supplierId: supplier.id } : {}),
          ...(dto.expectedOn !== undefined
            ? { expectedOn: dto.expectedOn ? dateColumn(dto.expectedOn) : null }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(total !== undefined ? { total } : {}),
        },
      });
      const after = await this.findOrder(tx, id);
      await this.audit.record(tx, {
        action: 'purchase-order.updated',
        entityType: 'purchase-order',
        entityId: id,
        before: {
          supplier: before.supplier.name,
          total: money(before.total),
          lines: before.items.length,
        },
        after: {
          supplier: after.supplier.name,
          total: money(after.total),
          lines: after.items.length,
        },
      });
      return toOrderDto(after);
    });
  }

  /** Sends a draft to the supplier: its lines are now fixed. */
  placeOrder(id: string): Promise<PurchaseOrderResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const order = await this.lockOrder(tx, id);
      if (order.status !== 'DRAFT') {
        throw conflict('PO_NOT_DRAFT', 'This order has already been placed');
      }
      await this.suppliers.forOrder(tx, order.supplierId);
      await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: 'ORDERED',
          orderedAt: new Date(),
          orderedById: RequestContext.requirePrincipal().userId,
        },
      });
      await this.audit.record(tx, {
        action: 'purchase-order.ordered',
        entityType: 'purchase-order',
        entityId: id,
        before: { status: 'DRAFT' },
        after: { status: 'ORDERED' },
        metadata: { number: order.number, total: money(order.total) },
      });
      return toOrderDto(await this.findOrder(tx, id));
    });
  }

  /** A draft or an order nothing has been received against. */
  cancelOrder(id: string, dto: CancelDocumentDto): Promise<PurchaseOrderResponseDto> {
    return this.finish(id, dto, ['DRAFT', 'ORDERED'], 'CANCELLED', 'PO_NOT_CANCELLABLE');
  }

  /** A part-delivered order the rest of which will not come. */
  closeOrder(id: string, dto: CancelDocumentDto): Promise<PurchaseOrderResponseDto> {
    return this.finish(id, dto, ['PARTIALLY_RECEIVED'], 'CLOSED', 'PO_NOT_CLOSABLE');
  }

  private finish(
    id: string,
    dto: CancelDocumentDto,
    from: readonly string[],
    to: 'CANCELLED' | 'CLOSED',
    reason: string,
  ): Promise<PurchaseOrderResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const order = await this.lockOrder(tx, id);
      if (!from.includes(order.status)) {
        throw conflict(
          reason,
          to === 'CANCELLED'
            ? 'Only a draft or an order with nothing received can be cancelled; close it instead'
            : 'Only a part-received order can be closed',
        );
      }
      await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: to,
          closedAt: new Date(),
          closedByName: RequestContext.requirePrincipal().fullName,
          closeReason: dto.reason,
        },
      });
      await this.audit.record(tx, {
        action: to === 'CANCELLED' ? 'purchase-order.cancelled' : 'purchase-order.closed',
        entityType: 'purchase-order',
        entityId: id,
        before: { status: order.status },
        after: { status: to, reason: dto.reason },
        metadata: { number: order.number },
      });
      return toOrderDto(await this.findOrder(tx, id));
    });
  }

  /** Each line at its cost: given, else the product's cost price, else 0. */
  private async priceLines(tx: Tx, lines: readonly PurchaseOrderLineDto[]) {
    const ids = lines.map((l) => l.productId);
    if (new Set(ids).size !== ids.length) {
      throw businessRule('DUPLICATE_PRODUCT', 'List each product once');
    }
    const products = await this.products.require(tx, ids, { active: true });
    return lines.map((line) => {
      const product = products.get(line.productId)!;
      const unitCost = line.unitCost ?? (product.costPrice ? money(product.costPrice) : '0.00');
      return {
        productId: line.productId,
        quantity: line.quantity,
        unitCost,
        lineTotal: lineCost(line.quantity, unitCost),
      };
    });
  }

  private async lockOrder(tx: Tx, id: string): Promise<OrderRow> {
    await tx.$queryRaw`SELECT id FROM purchase_orders
      WHERE id = ${id}::uuid AND tenant_id = ${RequestContext.requireTenantId()}::uuid FOR UPDATE`;
    return this.findOrder(tx, id);
  }

  private async findOrder(tx: Tx, id: string): Promise<OrderRow> {
    const row = await tx.purchaseOrder.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: ORDER_INCLUDE,
    });
    if (!row || !RequestContext.canAccessBranch(row.branchId)) {
      throw new NotFoundException('Purchase order not found');
    }
    return row;
  }

  // ---------------------------------------------------------------------------
  // Goods receipts
  // ---------------------------------------------------------------------------

  listReceipts(query: ListGoodsReceiptsQuery): Promise<PaginatedResult<GoodsReceiptResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
      const allowed = RequestContext.branchFilter();
      const term = query.search?.trim();
      const where: Prisma.GoodsReceiptWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.branchId
          ? { branchId: query.branchId }
          : allowed
            ? { branchId: { in: [...allowed] } }
            : {}),
        ...(query.purchaseOrderId ? { purchaseOrderId: query.purchaseOrderId } : {}),
        ...(term
          ? {
              OR: [
                { number: { contains: term, mode: 'insensitive' } },
                { supplierReference: { contains: term, mode: 'insensitive' } },
                { supplier: { name: { contains: term, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const rows = await tx.goodsReceipt.findMany({
        where,
        include: RECEIPT_INCLUDE,
        orderBy: [{ createdAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.goodsReceipt.count({ where });
      return PaginatedResult.of(rows.map(toReceiptDto), total, query);
    });
  }

  getReceipt(id: string): Promise<GoodsReceiptResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) =>
      toReceiptDto(await this.findReceipt(tx, id)),
    );
  }

  receive(dto: CreateGoodsReceiptDto, key: string | undefined): Promise<GoodsReceiptResponseDto> {
    return this.idempotency
      .execute(
        { scope: 'stock.receive', key, body: dto },
        async (tx) => {
          const row = await this.writeReceipt(tx, dto);
          return { entityId: row.id, value: toReceiptDto(row) };
        },
        (id) => this.getReceipt(id),
      )
      .then((outcome) => outcome.value);
  }

  private async writeReceipt(tx: Tx, dto: CreateGoodsReceiptDto): Promise<ReceiptRow> {
    const branch = await this.branches.requireAccessible(tx, dto.branchId);
    const tenantId = RequestContext.requireTenantId();
    const today = localDate(new Date(), branch.effectiveTimezone);
    const receivedOn = dto.receivedOn ?? today;
    if (receivedOn > today) {
      throw businessRule('FUTURE_DATE', 'Goods cannot be received on a future date');
    }

    const order = dto.purchaseOrderId ? await this.lockOrder(tx, dto.purchaseOrderId) : null;
    let supplierId: string | null = null;
    if (order) {
      if (order.branchId !== branch.id) {
        throw businessRule('PO_OTHER_BRANCH', `${order.number} is for delivery to another branch`);
      }
      if (!RECEIVABLE_PO_STATUSES.includes(order.status)) {
        throw conflict(
          'PO_NOT_RECEIVABLE',
          order.status === 'DRAFT'
            ? 'Place the order before receiving goods against it'
            : `${order.number} is ${order.status.toLowerCase()}: nothing more can be received`,
        );
      }
      if (dto.supplierId && dto.supplierId !== order.supplierId) {
        throw businessRule('SUPPLIER_MISMATCH', `${order.number} is from another supplier`);
      }
      supplierId = order.supplierId;
    } else if (dto.supplierId) {
      supplierId = (await this.suppliers.forOrder(tx, dto.supplierId)).id;
    }

    const products = await this.products.require(
      tx,
      dto.lines.map((l) => l.productId),
    );
    const orderLines = new Map(order?.items.map((i) => [i.id, i]) ?? []);
    const byProduct = new Map(order?.items.map((i) => [i.productId, i]) ?? []);
    const receivedNow = new Map<string, bigint>();
    const lines: {
      product: Product;
      orderLineId: string | null;
      quantity: string;
      unitCost: string;
      batchId: string | null;
    }[] = [];
    for (const line of dto.lines) {
      const product = products.get(line.productId)!;
      let orderLine: OrderRow['items'][number] | undefined;
      if (order) {
        orderLine = line.purchaseOrderLineId
          ? orderLines.get(line.purchaseOrderLineId)
          : byProduct.get(line.productId);
        if (!orderLine || orderLine.productId !== line.productId) {
          throw businessRule('NOT_ON_ORDER', `"${product.name}" is not on ${order.number}`);
        }
        const total = (receivedNow.get(orderLine.id) ?? 0n) + toMilli(line.quantity);
        receivedNow.set(orderLine.id, total);
        const left = outstanding(qty(orderLine.quantity), qty(orderLine.receivedQuantity));
        if (total > toMilli(left)) {
          throw businessRule(
            'OVER_RECEIPT',
            `Only ${left} ${product.unit} of "${product.name}" is still to come on ${order.number}`,
          );
        }
      } else if (line.purchaseOrderLineId) {
        throw businessRule('NOT_ON_ORDER', 'Choose the purchase order this line was delivered on');
      }
      const unitCost =
        line.unitCost ??
        (orderLine
          ? money(orderLine.unitCost)
          : product.costPrice
            ? money(product.costPrice)
            : null);
      if (unitCost === null) {
        throw businessRule('UNIT_COST_REQUIRED', `Give the cost of "${product.name}"`);
      }
      let batchId: string | null = null;
      if (product.trackBatches) {
        if (!line.batchNumber) {
          throw businessRule('BATCH_REQUIRED', `Give the batch number of "${product.name}"`);
        }
        batchId = await this.ledger.batchFor(
          tx,
          product.id,
          line.batchNumber,
          line.expiresOn ?? null,
        );
      } else if (line.batchNumber || line.expiresOn) {
        throw businessRule(
          'NOT_BATCH_TRACKED',
          `"${product.name}" does not record batches; turn batch tracking on first`,
        );
      }
      lines.push({
        product,
        orderLineId: orderLine?.id ?? null,
        quantity: line.quantity,
        unitCost,
        batchId,
      });
    }

    await this.ledger.lock(
      tx,
      branch.id,
      lines.map((l) => l.product.id),
    );
    const principal = RequestContext.requirePrincipal();
    const sequenceNumber = await this.sequences.next(tx, branch.id, 'GOODS_RECEIPT');
    const totals = lines.map((l) => lineCost(l.quantity, l.unitCost));
    const receipt = await tx.goodsReceipt.create({
      data: {
        tenantId,
        branchId: branch.id,
        sequenceNumber,
        number: formatDocumentNumber(GOODS_RECEIPT_PREFIX, branch.code, sequenceNumber),
        purchaseOrderId: order?.id ?? null,
        supplierId,
        supplierReference: dto.supplierReference ?? null,
        receivedOn: dateColumn(receivedOn),
        notes: dto.notes ?? null,
        total: sumMoney(totals),
        createdById: principal.userId,
        createdByName: principal.fullName,
      },
    });
    await tx.goodsReceiptItem.createMany({
      data: lines.map((l, index) => ({
        tenantId,
        goodsReceiptId: receipt.id,
        productId: l.product.id,
        purchaseOrderItemId: l.orderLineId,
        batchId: l.batchId,
        sortOrder: index,
        quantity: l.quantity,
        unitCost: l.unitCost,
        lineTotal: totals[index]!,
      })),
    });
    for (const l of lines) {
      await this.ledger.move(tx, {
        branchId: branch.id,
        productId: l.product.id,
        batchId: l.batchId,
        type: 'RECEIPT',
        quantity: l.quantity,
        unitCost: l.unitCost,
        refs: { goodsReceiptId: receipt.id },
        businessDate: receivedOn,
      });
    }

    // The product's cost follows its latest receipt.
    const latestCost = new Map(lines.map((l) => [l.product.id, l.unitCost]));
    for (const [productId, unitCost] of latestCost) {
      const product = products.get(productId)!;
      if (!product.costPrice || money(product.costPrice) !== unitCost) {
        await tx.product.update({ where: { id: productId }, data: { costPrice: unitCost } });
      }
    }

    let status: string | null = null;
    if (order) {
      for (const [orderLineId, milli] of receivedNow) {
        await tx.purchaseOrderItem.update({
          where: { id: orderLineId },
          data: { receivedQuantity: { increment: fromMilli(milli) } },
        });
      }
      const next = receivedStatus(
        order.items.map((i) => ({
          quantity: qty(i.quantity),
          receivedQuantity: fromMilli(
            toMilli(qty(i.receivedQuantity)) + (receivedNow.get(i.id) ?? 0n),
          ),
        })),
      );
      if (next !== order.status) {
        await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: next } });
      }
      status = next;
    }

    await this.audit.record(tx, {
      action: 'stock.received',
      entityType: 'goods-receipt',
      entityId: receipt.id,
      after: {
        number: receipt.number,
        purchaseOrder: order?.number ?? null,
        total: money(receipt.total),
        lines: lines.map((l) => ({
          product: l.product.name,
          quantity: l.quantity,
          unitCost: l.unitCost,
        })),
      },
      metadata: { branchId: branch.id, ...(status ? { purchaseOrderStatus: status } : {}) },
    });
    return this.findReceipt(tx, receipt.id);
  }

  private async findReceipt(tx: Tx, id: string): Promise<ReceiptRow> {
    const row = await tx.goodsReceipt.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: RECEIPT_INCLUDE,
    });
    if (!row || !RequestContext.canAccessBranch(row.branchId)) {
      throw new NotFoundException('Goods receipt not found');
    }
    return row;
  }
}

function toSummaryDto(row: SummaryRow): PurchaseOrderSummaryResponseDto {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    supplier: row.supplier,
    branch: row.branch,
    expectedOn: row.expectedOn ? fromDateColumn(row.expectedOn) : null,
    total: money(row.total),
    orderedAt: row.orderedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toOrderDto(row: OrderRow): PurchaseOrderResponseDto {
  return {
    ...toSummaryDto(row),
    notes: row.notes,
    lines: row.items.map((i) => ({
      id: i.id,
      product: toSummary(i.product),
      quantity: qty(i.quantity),
      receivedQuantity: qty(i.receivedQuantity),
      outstanding: outstanding(qty(i.quantity), qty(i.receivedQuantity)),
      unitCost: money(i.unitCost),
      lineTotal: money(i.lineTotal),
    })),
    receipts: row.receipts.map((r) => ({
      id: r.id,
      number: r.number,
      receivedOn: fromDateColumn(r.receivedOn),
      total: money(r.total),
    })),
    createdByName: row.createdByName,
    closedAt: row.closedAt?.toISOString() ?? null,
    closeReason: row.closeReason,
  };
}

export function toReceiptDto(row: ReceiptRow): GoodsReceiptResponseDto {
  return {
    id: row.id,
    number: row.number,
    branch: row.branch,
    purchaseOrder: row.purchaseOrder,
    supplier: row.supplier,
    supplierReference: row.supplierReference,
    receivedOn: fromDateColumn(row.receivedOn),
    notes: row.notes,
    total: money(row.total),
    lines: row.items.map((i) => ({
      id: i.id,
      product: toSummary(i.product),
      purchaseOrderLineId: i.purchaseOrderItemId,
      quantity: qty(i.quantity),
      unitCost: money(i.unitCost),
      lineTotal: money(i.lineTotal),
      batch: toBatch(i.batch),
    })),
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
  };
}
