import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  InventorySettingsResponseDto,
  ServiceRecipeResponseDto,
  SetRecipeDto,
  UpdateInventorySettingsDto,
} from './dto/inventory.dto.js';
import { qty } from './inventory.mapper.js';
import { ProductsService } from './products.service.js';

type Tx = TenantTransaction;

const ITEM_INCLUDE = {
  product: { select: { name: true, unit: true } },
} as const;

/**
 * Service recipes (BR-I1: what a service uses up each time it is done, taken
 * from stock when it is sold) and the business's stock policy.
 */
@Injectable()
export class RecipesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly products: ProductsService,
  ) {}

  /** Every service that has a recipe. */
  list(): Promise<ServiceRecipeResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const items = await tx.serviceRecipeItem.findMany({
        where: { tenantId: RequestContext.requireTenantId(), service: { deletedAt: null } },
        include: { ...ITEM_INCLUDE, service: { select: { name: true } } },
        orderBy: [{ serviceId: 'asc' }, { sortOrder: 'asc' }],
      });
      const recipes = new Map<string, ServiceRecipeResponseDto>();
      for (const item of items) {
        let recipe = recipes.get(item.serviceId);
        if (!recipe) {
          recipe = { serviceId: item.serviceId, serviceName: item.service.name, items: [] };
          recipes.set(item.serviceId, recipe);
        }
        recipe.items.push(toLine(item));
      }
      return [...recipes.values()].sort((a, b) => a.serviceName.localeCompare(b.serviceName));
    });
  }

  get(serviceId: string): Promise<ServiceRecipeResponseDto> {
    return this.prisma.withCurrentTenant((tx) => this.read(tx, serviceId));
  }

  /** Replaces a service's recipe with active consumable products (audited). */
  set(serviceId: string, dto: SetRecipeDto): Promise<ServiceRecipeResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.read(tx, serviceId);
      const ids = dto.items.map((i) => i.productId);
      if (new Set(ids).size !== ids.length) {
        throw businessRule('DUPLICATE_PRODUCT', 'List each product once');
      }
      const products = await this.products.require(tx, ids, { active: true });
      for (const product of products.values()) {
        if (!product.isConsumable) {
          throw businessRule(
            'NOT_CONSUMABLE',
            `"${product.name}" is not marked as used in services`,
          );
        }
      }
      const tenantId = RequestContext.requireTenantId();
      await tx.serviceRecipeItem.deleteMany({ where: { tenantId, serviceId } });
      if (dto.items.length) {
        await tx.serviceRecipeItem.createMany({
          data: dto.items.map((item, index) => ({
            tenantId,
            serviceId,
            productId: item.productId,
            quantity: item.quantity,
            sortOrder: index,
          })),
        });
      }
      const after = await this.read(tx, serviceId);
      await this.audit.record(tx, {
        action: 'service-recipe.updated',
        entityType: 'service',
        entityId: serviceId,
        before: { items: before.items.map((i) => `${i.quantity} ${i.unit} ${i.productName}`) },
        after: { items: after.items.map((i) => `${i.quantity} ${i.unit} ${i.productName}`) },
      });
      return after;
    });
  }

  /** What each of these services uses (only services with a recipe appear). */
  async recipesOf(
    tx: Tx,
    serviceIds: readonly string[],
  ): Promise<Map<string, { productId: string; quantity: string }[]>> {
    const recipes = new Map<string, { productId: string; quantity: string }[]>();
    if (!serviceIds.length) return recipes;
    const items = await tx.serviceRecipeItem.findMany({
      where: { tenantId: RequestContext.requireTenantId(), serviceId: { in: [...serviceIds] } },
      orderBy: [{ serviceId: 'asc' }, { sortOrder: 'asc' }],
    });
    for (const item of items) {
      const list = recipes.get(item.serviceId) ?? [];
      list.push({ productId: item.productId, quantity: qty(item.quantity) });
      recipes.set(item.serviceId, list);
    }
    return recipes;
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  settings(): Promise<InventorySettingsResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await tx.inventorySetting.findUnique({
        where: { tenantId: RequestContext.requireTenantId() },
      });
      return { allowNegativeStock: row?.allowNegativeStock ?? false };
    });
  }

  updateSettings(dto: UpdateInventorySettingsDto): Promise<InventorySettingsResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const before = await tx.inventorySetting.findUnique({ where: { tenantId } });
      const was = before?.allowNegativeStock ?? false;
      const updatedById = RequestContext.principal()?.userId ?? null;
      const row = await tx.inventorySetting.upsert({
        where: { tenantId },
        create: { tenantId, allowNegativeStock: dto.allowNegativeStock, updatedById },
        update: { allowNegativeStock: dto.allowNegativeStock, updatedById },
      });
      if (was !== row.allowNegativeStock) {
        await this.audit.record(tx, {
          action: 'inventory-settings.updated',
          entityType: 'inventory-settings',
          entityId: tenantId,
          before: { allowNegativeStock: was },
          after: { allowNegativeStock: row.allowNegativeStock },
        });
      }
      return { allowNegativeStock: row.allowNegativeStock };
    });
  }

  private async read(tx: Tx, serviceId: string): Promise<ServiceRecipeResponseDto> {
    const tenantId = RequestContext.requireTenantId();
    const service = await tx.service.findFirst({
      where: { id: serviceId, tenantId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!service) throw new NotFoundException('Service not found');
    const items = await tx.serviceRecipeItem.findMany({
      where: { tenantId, serviceId },
      include: ITEM_INCLUDE,
      orderBy: { sortOrder: 'asc' },
    });
    return { serviceId, serviceName: service.name, items: items.map(toLine) };
  }
}

function toLine(item: {
  productId: string;
  quantity: Prisma.Decimal;
  product: { name: string; unit: string };
}) {
  return {
    productId: item.productId,
    productName: item.product.name,
    unit: item.product.unit,
    quantity: qty(item.quantity),
  };
}
