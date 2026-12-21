import { Injectable, NotFoundException } from '@nestjs/common';
import type { Quote } from '../sales/sales.ports.js';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma, type Product } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  CreateProductCategoryDto,
  CreateProductDto,
  ListProductsQuery,
  ProductCategoryResponseDto,
  ProductResponseDto,
  RetailProductResponseDto,
  UpdateProductCategoryDto,
  UpdateProductDto,
} from './dto/inventory.dto.js';
import { money, qty } from './inventory.mapper.js';

type Tx = TenantTransaction;

const PRODUCT_INCLUDE = {
  category: { select: { name: true } },
} as const satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof PRODUCT_INCLUDE }>;

/**
 * The product catalogue (BR-I1): categories and products, retail (sold at
 * the till), consumable (used up by services) or both. Products are retired,
 * never deleted: the stock ledger and invoices refer to them. Price and cost
 * changes are audited.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Categories
  // ---------------------------------------------------------------------------

  categories(): Promise<ProductCategoryResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const rows = await tx.productCategory.findMany({
        where: { tenantId: RequestContext.requireTenantId() },
        include: { _count: { select: { products: true } } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        sortOrder: r.sortOrder,
        productCount: r._count.products,
      }));
    });
  }

  createCategory(dto: CreateProductCategoryDto): Promise<ProductCategoryResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await guard('CATEGORY_NAME_TAKEN', 'A category with this name exists', () =>
        tx.productCategory.create({
          data: {
            tenantId: RequestContext.requireTenantId(),
            name: dto.name,
            sortOrder: dto.sortOrder ?? 0,
          },
        }),
      );
      await this.audit.record(tx, {
        action: 'product-category.created',
        entityType: 'product-category',
        entityId: row.id,
        after: { name: row.name },
      });
      return { id: row.id, name: row.name, sortOrder: row.sortOrder, productCount: 0 };
    });
  }

  updateCategory(id: string, dto: UpdateProductCategoryDto): Promise<ProductCategoryResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.findCategory(tx, id);
      const row = await guard('CATEGORY_NAME_TAKEN', 'A category with this name exists', () =>
        tx.productCategory.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          },
          include: { _count: { select: { products: true } } },
        }),
      );
      const diff = diffSnapshots(
        { name: before.name, sortOrder: before.sortOrder },
        { name: row.name, sortOrder: row.sortOrder },
      );
      if (diff) {
        await this.audit.record(tx, {
          action: 'product-category.updated',
          entityType: 'product-category',
          entityId: id,
          ...diff,
        });
      }
      return {
        id: row.id,
        name: row.name,
        sortOrder: row.sortOrder,
        productCount: row._count.products,
      };
    });
  }

  /** Only an empty category can be deleted (409 CATEGORY_IN_USE). */
  deleteCategory(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.findCategory(tx, id);
      const used = await tx.product.count({ where: { tenantId: row.tenantId, categoryId: id } });
      if (used) {
        throw conflict('CATEGORY_IN_USE', 'Move its products to another category first');
      }
      await tx.productCategory.delete({ where: { id } });
      await this.audit.record(tx, {
        action: 'product-category.deleted',
        entityType: 'product-category',
        entityId: id,
        before: { name: row.name },
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Products
  // ---------------------------------------------------------------------------

  list(query: ListProductsQuery): Promise<PaginatedResult<ProductResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const term = query.search?.trim();
      const where: Prisma.ProductWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.kind === 'retail' ? { isRetail: true } : {}),
        ...(query.kind === 'consumable' ? { isConsumable: true } : {}),
        ...(query.active !== undefined ? { isActive: query.active } : {}),
        ...(term
          ? {
              OR: [
                { name: { contains: term, mode: 'insensitive' } },
                { sku: { contains: term, mode: 'insensitive' } },
                { barcode: term },
              ],
            }
          : {}),
      };
      const rows = await tx.product.findMany({
        where,
        include: PRODUCT_INCLUDE,
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.product.count({ where });
      const onHand = await this.onHand(
        tx,
        rows.map((r) => r.id),
      );
      return PaginatedResult.of(
        rows.map((r) => toProductDto(r, onHand.get(r.id))),
        total,
        query,
      );
    });
  }

  get(id: string): Promise<ProductResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.find(tx, id);
      return toProductDto(row, (await this.onHand(tx, [id])).get(id));
    });
  }

  create(dto: CreateProductDto): Promise<ProductResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const fields = {
        name: dto.name,
        categoryId: dto.categoryId ?? null,
        description: dto.description ?? null,
        sku: dto.sku ?? null,
        barcode: dto.barcode ?? null,
        unit: dto.unit ?? 'pcs',
        isRetail: dto.isRetail ?? true,
        isConsumable: dto.isConsumable ?? false,
        retailPrice: dto.retailPrice ?? null,
        costPrice: dto.costPrice ?? null,
        trackBatches: dto.trackBatches ?? false,
        reorderLevel: dto.reorderLevel ?? null,
        isActive: dto.isActive ?? true,
      };
      await this.validate(tx, fields);
      const row = await guardProduct(() =>
        tx.product.create({
          data: {
            ...fields,
            tenantId: RequestContext.requireTenantId(),
            createdById: RequestContext.principal()?.userId ?? null,
          },
          include: PRODUCT_INCLUDE,
        }),
      );
      await this.audit.record(tx, {
        action: 'product.created',
        entityType: 'product',
        entityId: row.id,
        after: snapshot(row),
      });
      return toProductDto(row, undefined);
    });
  }

  update(id: string, dto: UpdateProductDto): Promise<ProductResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      const pick = <K extends keyof UpdateProductDto>(key: K, current: unknown) =>
        dto[key] !== undefined ? dto[key] : current;
      await this.validate(tx, {
        categoryId: pick('categoryId', before.categoryId) as string | null,
        isRetail: pick('isRetail', before.isRetail) as boolean,
        isConsumable: pick('isConsumable', before.isConsumable) as boolean,
        retailPrice: pick('retailPrice', before.retailPrice) as string | Prisma.Decimal | null,
      });
      const row = await guardProduct(() =>
        tx.product.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.sku !== undefined ? { sku: dto.sku } : {}),
            ...(dto.barcode !== undefined ? { barcode: dto.barcode } : {}),
            ...(dto.unit !== undefined ? { unit: dto.unit } : {}),
            ...(dto.isRetail !== undefined ? { isRetail: dto.isRetail } : {}),
            ...(dto.isConsumable !== undefined ? { isConsumable: dto.isConsumable } : {}),
            ...(dto.retailPrice !== undefined ? { retailPrice: dto.retailPrice } : {}),
            ...(dto.costPrice !== undefined ? { costPrice: dto.costPrice } : {}),
            ...(dto.trackBatches !== undefined ? { trackBatches: dto.trackBatches } : {}),
            ...(dto.reorderLevel !== undefined ? { reorderLevel: dto.reorderLevel } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
          include: PRODUCT_INCLUDE,
        }),
      );
      const diff = diffSnapshots(snapshot(before), snapshot(row));
      if (diff) {
        await this.audit.record(tx, {
          action: 'product.updated',
          entityType: 'product',
          entityId: id,
          ...diff,
        });
      }
      return toProductDto(row, (await this.onHand(tx, [id])).get(id));
    });
  }

  /** Active retail products with what a branch has: the till's product list. */
  retail(branchId: string): Promise<RetailProductResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, branchId);
      const tenantId = RequestContext.requireTenantId();
      const rows = await tx.product.findMany({
        where: { tenantId, isActive: true, isRetail: true, retailPrice: { not: null } },
        include: PRODUCT_INCLUDE,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const balances = await tx.stockBalance.findMany({
        where: { tenantId, branchId: branch.id, productId: { in: rows.map((r) => r.id) } },
        select: { productId: true, quantity: true },
      });
      const held = new Map(balances.map((b) => [b.productId, b.quantity]));
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        sku: r.sku,
        unit: r.unit,
        barcode: r.barcode,
        retailPrice: money(r.retailPrice!),
        categoryName: r.category?.name ?? null,
        onHand: qty(held.get(r.id)),
      }));
    });
  }

  // --- For the rest of inventory (in the caller's transaction) -------------------

  /** Products by id (422 UNKNOWN_PRODUCT unless all exist; `active` also requires them active). */
  async require(
    tx: Tx,
    ids: readonly string[],
    options: { active?: boolean } = {},
  ): Promise<Map<string, Product>> {
    const unique = [...new Set(ids)];
    const rows = await tx.product.findMany({
      where: {
        tenantId: RequestContext.requireTenantId(),
        id: { in: unique },
        ...(options.active ? { isActive: true } : {}),
      },
    });
    if (rows.length !== unique.length) {
      throw businessRule('UNKNOWN_PRODUCT', 'One or more products do not exist or are retired');
    }
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Till names and prices of active retail products (422 UNKNOWN_PRODUCT otherwise). */
  async quotes(tx: Tx, ids: readonly string[]): Promise<Map<string, Quote>> {
    const products = await this.require(tx, ids, { active: true });
    const quotes = new Map<string, Quote>();
    for (const product of products.values()) {
      if (!product.isRetail || !product.retailPrice) {
        throw businessRule('UNKNOWN_PRODUCT', `"${product.name}" is not sold at the till`);
      }
      quotes.set(product.id, { description: product.name, unitPrice: money(product.retailPrice) });
    }
    return quotes;
  }

  /** On hand across the branches the user can access. */
  private async onHand(tx: Tx, ids: readonly string[]): Promise<Map<string, Prisma.Decimal>> {
    if (!ids.length) return new Map();
    const allowed = RequestContext.branchFilter();
    const sums = await tx.stockBalance.groupBy({
      by: ['productId'],
      where: {
        tenantId: RequestContext.requireTenantId(),
        productId: { in: [...ids] },
        ...(allowed ? { branchId: { in: [...allowed] } } : {}),
      },
      _sum: { quantity: true },
    });
    return new Map(sums.map((s) => [s.productId, s._sum.quantity ?? new Prisma.Decimal(0)]));
  }

  private async validate(
    tx: Tx,
    fields: {
      categoryId?: string | null;
      isRetail: boolean;
      isConsumable: boolean;
      retailPrice?: string | Prisma.Decimal | null;
    },
  ): Promise<void> {
    if (!fields.isRetail && !fields.isConsumable) {
      throw businessRule(
        'PRODUCT_USE_REQUIRED',
        'A product is sold at the till, used in services, or both',
      );
    }
    if (fields.isRetail && (fields.retailPrice === null || fields.retailPrice === undefined)) {
      throw businessRule('RETAIL_PRICE_REQUIRED', 'Give the till price of a retail product');
    }
    if (fields.categoryId) await this.findCategory(tx, fields.categoryId, true);
  }

  private async find(tx: Tx, id: string): Promise<ProductRow> {
    const row = await tx.product.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: PRODUCT_INCLUDE,
    });
    if (!row) throw new NotFoundException('Product not found');
    return row;
  }

  private async findCategory(tx: Tx, id: string, asInput = false) {
    const row = await tx.productCategory.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
    });
    if (!row) {
      if (asInput) throw businessRule('UNKNOWN_CATEGORY', 'This category does not exist');
      throw new NotFoundException('Category not found');
    }
    return row;
  }
}

async function guard<T>(reason: string, message: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict(reason, message);
    throw error;
  }
}

const guardProduct = <T>(work: () => Promise<T>) =>
  guard('PRODUCT_TAKEN', 'Another product has this name, code (SKU) or barcode', work);

function snapshot(row: ProductRow) {
  return {
    name: row.name,
    category: row.category?.name ?? null,
    sku: row.sku,
    barcode: row.barcode,
    unit: row.unit,
    isRetail: row.isRetail,
    isConsumable: row.isConsumable,
    retailPrice: row.retailPrice ? money(row.retailPrice) : null,
    costPrice: row.costPrice ? money(row.costPrice) : null,
    trackBatches: row.trackBatches,
    reorderLevel: row.reorderLevel ? qty(row.reorderLevel) : null,
    isActive: row.isActive,
  };
}

export function toProductDto(
  row: ProductRow,
  onHand: Prisma.Decimal | undefined,
): ProductResponseDto {
  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    unit: row.unit,
    categoryId: row.categoryId,
    categoryName: row.category?.name ?? null,
    description: row.description,
    barcode: row.barcode,
    isRetail: row.isRetail,
    isConsumable: row.isConsumable,
    retailPrice: row.retailPrice ? money(row.retailPrice) : null,
    costPrice: row.costPrice ? money(row.costPrice) : null,
    trackBatches: row.trackBatches,
    reorderLevel: row.reorderLevel ? qty(row.reorderLevel) : null,
    isActive: row.isActive,
    onHand: qty(onHand),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
