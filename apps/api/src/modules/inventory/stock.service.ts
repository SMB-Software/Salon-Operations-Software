import { BadRequestException, Injectable } from '@nestjs/common';
import { isLowStock, lineCost } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { CursorPaginatedResult, TimeIdCursor } from '../../common/dto/cursor-pagination.dto.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { dateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  BatchesQuery,
  BatchLevelResponseDto,
  ListMovementsQuery,
  ListStockQuery,
  LowStockQuery,
  SetReorderLevelDto,
  StockLevelResponseDto,
  StockMovementResponseDto,
} from './dto/inventory.dto.js';
import { MOVEMENT_INCLUDE, qty, toMovementDto } from './inventory.mapper.js';
import { ProductsService } from './products.service.js';
import { StockLedgerService } from './stock-ledger.service.js';

interface LevelRow {
  product_id: string;
  name: string;
  sku: string | null;
  unit: string;
  is_active: boolean;
  category_name: string | null;
  cost_price: Prisma.Decimal | null;
  product_level: Prisma.Decimal | null;
  branch_id: string;
  quantity: Prisma.Decimal;
  branch_level: Prisma.Decimal | null;
}

/** Most rows the low-stock list returns (it is an alert list, not a report). */
const LOW_STOCK_LIMIT = 500;

/**
 * Reading stock (BR-I2, BR-I4): levels per branch, low-stock alerts, the
 * movement ledger and batches. Branch-scoped users see their branches only.
 */
@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly products: ProductsService,
    private readonly ledger: StockLedgerService,
  ) {}

  /** What a branch holds of each product (active products, and retired ones it still holds). */
  levels(query: ListStockQuery): Promise<PaginatedResult<StockLevelResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, query.branchId);
      const tenantId = RequestContext.requireTenantId();
      const term = query.search?.trim() ? `%${escapeLike(query.search.trim())}%` : null;
      const search = query.search?.trim() || null;
      const level = Prisma.sql`COALESCE(b.reorder_level, p.reorder_level)`;
      const from = Prisma.sql`
        FROM products p
        LEFT JOIN product_categories c ON c.tenant_id = p.tenant_id AND c.id = p.category_id
        LEFT JOIN stock_balances b
          ON b.tenant_id = p.tenant_id AND b.product_id = p.id AND b.branch_id = ${branch.id}::uuid
        WHERE p.tenant_id = ${tenantId}::uuid
          AND (p.is_active OR COALESCE(b.quantity, 0) <> 0)
          AND (${query.categoryId ?? null}::uuid IS NULL
            OR p.category_id = ${query.categoryId ?? null}::uuid)
          AND (${term}::text IS NULL OR p.name ILIKE ${term}::text OR p.sku ILIKE ${term}::text
            OR p.barcode = ${search}::text)
          AND (NOT ${query.low ?? false}::boolean
            OR (${level} IS NOT NULL AND COALESCE(b.quantity, 0) <= ${level}))`;
      const rows = await tx.$queryRaw<LevelRow[]>`
        SELECT p.id AS product_id, p.name, p.sku, p.unit, p.is_active, c.name AS category_name,
          p.cost_price, p.reorder_level AS product_level, ${branch.id}::uuid AS branch_id,
          COALESCE(b.quantity, 0) AS quantity, b.reorder_level AS branch_level
        ${from}
        ORDER BY p.name, p.id
        LIMIT ${query.pageSize} OFFSET ${query.skip}`;
      const [count] = await tx.$queryRaw<{ total: bigint }[]>`SELECT COUNT(*) AS total ${from}`;
      return PaginatedResult.of(
        rows.map((r) => toLevel(r, branch.name)),
        Number(count?.total ?? 0),
        query,
      );
    });
  }

  /** Products at or below their reorder level, at one branch or all the user's branches. */
  low(query: LowStockQuery): Promise<StockLevelResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      let branches: { id: string; name: string }[];
      if (query.branchId) {
        const branch = await this.branches.requireAccessible(tx, query.branchId);
        branches = [{ id: branch.id, name: branch.name }];
      } else {
        const access = RequestContext.requirePrincipal().branchAccess;
        branches = await this.branches.options(tx, tenantId, access);
      }
      if (!branches.length) return [];
      const names = new Map(branches.map((b) => [b.id, b.name]));
      const level = Prisma.sql`COALESCE(b.reorder_level, p.reorder_level)`;
      const rows = await tx.$queryRaw<LevelRow[]>`
        SELECT p.id AS product_id, p.name, p.sku, p.unit, p.is_active, c.name AS category_name,
          p.cost_price, p.reorder_level AS product_level, br.id AS branch_id,
          COALESCE(b.quantity, 0) AS quantity, b.reorder_level AS branch_level
        FROM unnest(${branches.map((b) => b.id)}::uuid[]) AS br(id)
        CROSS JOIN products p
        LEFT JOIN product_categories c ON c.tenant_id = p.tenant_id AND c.id = p.category_id
        LEFT JOIN stock_balances b
          ON b.tenant_id = p.tenant_id AND b.product_id = p.id AND b.branch_id = br.id
        WHERE p.tenant_id = ${tenantId}::uuid AND p.is_active
          AND ${level} IS NOT NULL AND COALESCE(b.quantity, 0) <= ${level}
        ORDER BY p.name, p.id, br.id
        LIMIT ${LOW_STOCK_LIMIT}`;
      return rows.map((r) => toLevel(r, names.get(r.branch_id) ?? ''));
    });
  }

  /** The stock ledger, newest first. */
  movements(query: ListMovementsQuery): Promise<CursorPaginatedResult<StockMovementResponseDto>> {
    const cursor = query.cursor ? TimeIdCursor.decode(query.cursor) : undefined;
    if (cursor === null) throw new BadRequestException('Invalid cursor');
    return this.prisma.withCurrentTenant(async (tx) => {
      if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
      const allowed = RequestContext.branchFilter();
      const where: Prisma.StockMovementWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.branchId
          ? { branchId: query.branchId }
          : allowed
            ? { branchId: { in: [...allowed] } }
            : {}),
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.from || query.to
          ? {
              businessDate: {
                ...(query.from ? { gte: dateColumn(query.from) } : {}),
                ...(query.to ? { lte: dateColumn(query.to) } : {}),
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
      const rows = await tx.stockMovement.findMany({
        where,
        include: MOVEMENT_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      const nextCursor =
        rows.length > query.limit && last ? TimeIdCursor.encode(last.createdAt, last.id) : null;
      return new CursorPaginatedResult(page.map(toMovementDto), {
        limit: query.limit,
        nextCursor,
      });
    });
  }

  /** What is left of each batch of a product at a branch. */
  batches(query: BatchesQuery): Promise<BatchLevelResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, query.branchId);
      await this.products.require(tx, [query.productId]);
      const levels = await this.ledger.batchStock(tx, branch.id, query.productId);
      return levels.map((b) => ({
        id: b.id,
        batchNumber: b.batchNumber,
        expiresOn: b.expiresOn,
        quantity: b.quantity,
        receivedOn: b.receivedOn,
      }));
    });
  }

  /** Sets (or clears) a branch's own low-stock threshold for a product. */
  setReorderLevel(dto: SetReorderLevelDto): Promise<StockLevelResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, dto.branchId);
      await this.products.require(tx, [dto.productId]);
      const tenantId = RequestContext.requireTenantId();
      const balance = await tx.stockBalance.findUnique({
        where: {
          tenantId_branchId_productId: { tenantId, branchId: branch.id, productId: dto.productId },
        },
      });
      const before = balance?.reorderLevel ? qty(balance.reorderLevel) : null;
      await tx.stockBalance.upsert({
        where: {
          tenantId_branchId_productId: { tenantId, branchId: branch.id, productId: dto.productId },
        },
        create: {
          tenantId,
          branchId: branch.id,
          productId: dto.productId,
          reorderLevel: dto.reorderLevel ?? null,
        },
        update: { reorderLevel: dto.reorderLevel ?? null },
      });
      const after =
        dto.reorderLevel === null || dto.reorderLevel === undefined
          ? null
          : qty(new Prisma.Decimal(dto.reorderLevel));
      if (before !== after) {
        await this.audit.record(tx, {
          action: 'stock.reorder-level-set',
          entityType: 'product',
          entityId: dto.productId,
          before: { reorderLevel: before },
          after: { reorderLevel: after },
          metadata: { branchId: branch.id },
        });
      }
      const [row] = await tx.$queryRaw<LevelRow[]>`
        SELECT p.id AS product_id, p.name, p.sku, p.unit, p.is_active, c.name AS category_name,
          p.cost_price, p.reorder_level AS product_level, b.branch_id,
          b.quantity, b.reorder_level AS branch_level
        FROM stock_balances b
        JOIN products p ON p.tenant_id = b.tenant_id AND p.id = b.product_id
        LEFT JOIN product_categories c ON c.tenant_id = p.tenant_id AND c.id = p.category_id
        WHERE b.tenant_id = ${tenantId}::uuid AND b.branch_id = ${branch.id}::uuid
          AND b.product_id = ${dto.productId}::uuid`;
      return toLevel(row!, branch.name);
    });
  }
}

function toLevel(r: LevelRow, branchName: string): StockLevelResponseDto {
  const quantity = qty(new Prisma.Decimal(r.quantity));
  const branchLevel = r.branch_level !== null ? qty(new Prisma.Decimal(r.branch_level)) : null;
  const productLevel = r.product_level !== null ? qty(new Prisma.Decimal(r.product_level)) : null;
  const reorderLevel = branchLevel ?? productLevel;
  const cost = r.cost_price !== null ? new Prisma.Decimal(r.cost_price).toFixed(2) : null;
  const positive = new Prisma.Decimal(r.quantity).greaterThan(0);
  return {
    product: {
      id: r.product_id,
      name: r.name,
      sku: r.sku,
      unit: r.unit,
      categoryName: r.category_name,
      isActive: r.is_active,
    },
    branch: { id: r.branch_id, name: branchName },
    quantity,
    reorderLevel,
    branchReorderLevel: branchLevel,
    low: isLowStock(quantity, reorderLevel),
    value: cost && positive ? lineCost(quantity, cost) : '0.00',
  };
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);
