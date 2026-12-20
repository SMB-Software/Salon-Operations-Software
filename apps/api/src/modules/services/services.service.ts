import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  BranchPriceDto,
  CreateServiceDto,
  ListServicesQuery,
  ServiceResponseDto,
  UpdateServiceDto,
} from './dto/service.dto.js';

type Tx = Prisma.TransactionClient;

const WITH_RELATIONS = {
  branchPrices: { orderBy: { branchId: 'asc' } },
  addons: { select: { addonServiceId: true }, orderBy: { addonServiceId: 'asc' } },
  resources: { select: { resourceId: true }, orderBy: { resourceId: 'asc' } },
} as const satisfies Prisma.ServiceInclude;

type ServiceWithRelations = Prisma.ServiceGetPayload<{ include: typeof WITH_RELATIONS }>;

/** What booking needs to know about a service at one branch. */
export interface BookableService {
  id: string;
  name: string;
  /** The branch duration if set, else the standard one. */
  durationMinutes: number;
  /** The branch price if set, else the standard one. */
  price: Prisma.Decimal;
  /** Active resources at the branch this service can use. Empty: none needed. */
  resourceIds: string[];
}

/**
 * The service catalogue (BR-O2): services with standard prices and durations,
 * per-branch prices, suggested add-ons and the resources they use.
 *
 * Services are business-wide; prices may differ by branch. Price changes are
 * audited (BR-U6). Services are soft-deleted because appointments (and later
 * invoices) refer to them.
 */
@Injectable()
export class ServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
  ) {}

  list(query: ListServicesQuery): Promise<PaginatedResult<ServiceResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const where: Prisma.ServiceWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        deletedAt: null,
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.status === 'all' ? {} : { isActive: query.status === 'active' }),
        ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
      };
      const rows = await tx.service.findMany({
        where,
        include: WITH_RELATIONS,
        orderBy: [{ [query.sort]: query.order }, { name: 'asc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.service.count({ where });
      return PaginatedResult.of(rows.map(toServiceDto), total, query);
    });
  }

  /**
   * Every active service with its price and duration at `branchId`, for the
   * booking screen. Unpaginated: a catalogue is at most a few hundred rows.
   */
  bookable(branchId: string): Promise<ServiceResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.branches.requireAccessible(tx, branchId);
      const rows = await tx.service.findMany({
        where: { tenantId: RequestContext.requireTenantId(), deletedAt: null, isActive: true },
        include: {
          ...WITH_RELATIONS,
          resources: {
            where: { resource: { branchId, isActive: true, deletedAt: null } },
            select: { resourceId: true },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return rows.map((row) => {
        const dto = toServiceDto(row);
        const local = row.branchPrices.find((p) => p.branchId === branchId);
        return {
          ...dto,
          price: (local?.price ?? row.price).toFixed(2),
          durationMinutes: local?.durationMinutes ?? row.durationMinutes,
        };
      });
    });
  }

  get(id: string): Promise<ServiceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toServiceDto(await this.find(tx, id)));
  }

  create(dto: CreateServiceDto): Promise<ServiceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const { branchPrices, addonServiceIds, resourceIds, price, ...fields } = dto;
      await this.assertCategory(tx, fields.categoryId);
      const service = await tx.service.create({
        data: { ...fields, tenantId, price: new Prisma.Decimal(price) },
      });
      await this.replaceLinks(tx, service.id, { branchPrices, addonServiceIds, resourceIds });
      await this.audit.record(tx, {
        action: 'service.created',
        entityType: 'service',
        entityId: service.id,
        after: {
          name: service.name,
          price: service.price,
          durationMinutes: service.durationMinutes,
        },
      });
      return toServiceDto(await this.find(tx, service.id));
    });
  }

  update(id: string, dto: UpdateServiceDto): Promise<ServiceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      const { branchPrices, addonServiceIds, resourceIds, price, ...fields } = dto;
      if (fields.categoryId !== undefined) await this.assertCategory(tx, fields.categoryId);
      const changes = {
        ...fields,
        ...(price !== undefined ? { price: new Prisma.Decimal(price) } : {}),
      };
      await tx.service.update({ where: { id }, data: changes });
      await this.replaceLinks(tx, id, { branchPrices, addonServiceIds, resourceIds });
      const after = await this.find(tx, id);

      const diff = diffSnapshots(
        { ...before, ...linkSnapshot(before) },
        {
          ...changes,
          ...(branchPrices !== undefined ? { branchPrices: linkSnapshot(after).branchPrices } : {}),
          ...(addonServiceIds !== undefined
            ? { addonServiceIds: linkSnapshot(after).addonServiceIds }
            : {}),
          ...(resourceIds !== undefined ? { resourceIds: linkSnapshot(after).resourceIds } : {}),
        },
      );
      if (diff) {
        await this.audit.record(tx, {
          action: 'service.updated',
          entityType: 'service',
          entityId: id,
          ...diff,
        });
      }
      return toServiceDto(after);
    });
  }

  /** Soft delete. Past appointments keep their service; it disappears from booking. */
  remove(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const service = await this.find(tx, id);
      await tx.service.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await tx.serviceAddon.deleteMany({
        where: { tenantId: service.tenantId, addonServiceId: id },
      });
      await this.audit.record(tx, {
        action: 'service.deleted',
        entityType: 'service',
        entityId: id,
        before: { name: service.name },
      });
    });
  }

  /**
   * The services of a booking, priced for `branchId`. 422 UNKNOWN_SERVICE if
   * any is missing, deleted or inactive.
   */
  async forBooking(
    tx: Tx,
    branchId: string,
    serviceIds: readonly string[],
  ): Promise<Map<string, BookableService>> {
    const unique = [...new Set(serviceIds)];
    const rows = await tx.service.findMany({
      where: {
        id: { in: unique },
        tenantId: RequestContext.requireTenantId(),
        deletedAt: null,
        isActive: true,
      },
      include: {
        branchPrices: { where: { branchId } },
        resources: {
          where: { resource: { branchId, isActive: true, deletedAt: null } },
          select: { resourceId: true },
        },
      },
    });
    if (rows.length !== unique.length) {
      throw businessRule('UNKNOWN_SERVICE', 'One or more services are not available for booking');
    }
    return new Map(
      rows.map((row) => {
        const local = row.branchPrices[0];
        return [
          row.id,
          {
            id: row.id,
            name: row.name,
            durationMinutes: local?.durationMinutes ?? row.durationMinutes,
            price: local?.price ?? row.price,
            resourceIds: row.resources.map((r) => r.resourceId),
          },
        ];
      }),
    );
  }

  /** 422 UNKNOWN_SERVICE unless every id is a live service (skills editor). */
  async assertExist(tx: Tx, ids: readonly string[]): Promise<void> {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const found = await tx.service.count({
      where: { id: { in: unique }, tenantId: RequestContext.requireTenantId(), deletedAt: null },
    });
    if (found !== unique.length) {
      throw businessRule('UNKNOWN_SERVICE', 'One or more services do not exist');
    }
  }

  private async replaceLinks(
    tx: Tx,
    serviceId: string,
    links: {
      branchPrices?: BranchPriceDto[];
      addonServiceIds?: string[];
      resourceIds?: string[];
    },
  ): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    if (links.branchPrices) {
      const branchIds = links.branchPrices.map((p) => p.branchId);
      if (new Set(branchIds).size !== branchIds.length) {
        throw businessRule('DUPLICATE_BRANCH_PRICE', 'Each branch can have one price');
      }
      await this.branches.assertBranchesExist(tx, tenantId, branchIds);
      await tx.serviceBranchPrice.deleteMany({ where: { tenantId, serviceId } });
      if (links.branchPrices.length) {
        await tx.serviceBranchPrice.createMany({
          data: links.branchPrices.map((p) => ({
            tenantId,
            serviceId,
            branchId: p.branchId,
            price: new Prisma.Decimal(p.price),
            durationMinutes: p.durationMinutes ?? null,
          })),
        });
      }
    }
    if (links.addonServiceIds) {
      if (links.addonServiceIds.includes(serviceId)) {
        throw businessRule('ADDON_IS_SELF', 'A service cannot be its own add-on');
      }
      await this.assertExist(tx, links.addonServiceIds);
      await tx.serviceAddon.deleteMany({ where: { tenantId, serviceId } });
      if (links.addonServiceIds.length) {
        await tx.serviceAddon.createMany({
          data: links.addonServiceIds.map((addonServiceId) => ({
            tenantId,
            serviceId,
            addonServiceId,
          })),
        });
      }
    }
    if (links.resourceIds) {
      const unique = [...new Set(links.resourceIds)];
      const found = await tx.resource.count({
        where: { id: { in: unique }, tenantId, deletedAt: null },
      });
      if (found !== unique.length) {
        throw businessRule('UNKNOWN_RESOURCE', 'One or more resources do not exist');
      }
      await tx.serviceResource.deleteMany({ where: { tenantId, serviceId } });
      if (unique.length) {
        await tx.serviceResource.createMany({
          data: unique.map((resourceId) => ({ tenantId, serviceId, resourceId })),
        });
      }
    }
  }

  /**
   * Category of each service (deleted ones too: invoices refer to them), for
   * commission rules that target a category.
   */
  async categoriesFor(tx: Tx, ids: readonly string[]): Promise<Map<string, string | null>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await tx.service.findMany({
      where: { id: { in: unique }, tenantId: RequestContext.requireTenantId() },
      select: { id: true, categoryId: true },
    });
    return new Map(rows.map((r) => [r.id, r.categoryId]));
  }

  /** 422 UNKNOWN_CATEGORY unless the category exists (no-op for null). */
  async assertCategory(tx: Tx, categoryId: string | null | undefined): Promise<void> {
    if (!categoryId) return;
    const found = await tx.serviceCategory.count({
      where: { id: categoryId, tenantId: RequestContext.requireTenantId() },
    });
    if (!found) throw businessRule('UNKNOWN_CATEGORY', 'This category does not exist');
  }

  private async find(tx: Tx, id: string): Promise<ServiceWithRelations> {
    const service = await tx.service.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), deletedAt: null },
      include: WITH_RELATIONS,
    });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }
}

function linkSnapshot(service: ServiceWithRelations) {
  return {
    branchPrices: service.branchPrices.map((p) => ({
      branchId: p.branchId,
      price: p.price.toFixed(2),
      durationMinutes: p.durationMinutes,
    })),
    addonServiceIds: service.addons.map((a) => a.addonServiceId),
    resourceIds: service.resources.map((r) => r.resourceId),
  };
}

export function toServiceDto(service: ServiceWithRelations): ServiceResponseDto {
  const links = linkSnapshot(service);
  return {
    id: service.id,
    name: service.name,
    description: service.description,
    categoryId: service.categoryId,
    durationMinutes: service.durationMinutes,
    price: service.price.toFixed(2),
    isActive: service.isActive,
    sortOrder: service.sortOrder,
    branchPrices: links.branchPrices,
    addonServiceIds: links.addonServiceIds,
    resourceIds: links.resourceIds,
    createdAt: service.createdAt.toISOString(),
    updatedAt: service.updatedAt.toISOString(),
  };
}
