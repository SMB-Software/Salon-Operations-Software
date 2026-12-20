import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { ServicesService } from '../services/services.service.js';
import type { Quote } from '../sales/sales.ports.js';
import type {
  CreatePackageDto,
  ListPackagesQuery,
  PackageServiceDto,
  ServicePackageResponseDto,
  UpdatePackageDto,
} from './dto/packages.dto.js';

type Tx = TenantTransaction;

export const PACKAGE_INCLUDE = {
  services: {
    include: { service: { select: { name: true } } },
    orderBy: { sortOrder: 'asc' },
  },
} as const satisfies Prisma.ServicePackageInclude;

export type PackageRow = Prisma.ServicePackageGetPayload<{ include: typeof PACKAGE_INCLUDE }>;

/**
 * The package catalogue (BR-P1): sessions of one or more services sold
 * together for one price, usable for a number of days. Changing a package
 * only affects future sales: a client's package freezes its name, price,
 * sessions and expiry when it is sold.
 */
@Injectable()
export class PackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly services: ServicesService,
  ) {}

  list(query: ListPackagesQuery): Promise<ServicePackageResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const rows = await tx.servicePackage.findMany({
        where: {
          tenantId: RequestContext.requireTenantId(),
          ...(query.active !== undefined ? { isActive: query.active } : {}),
        },
        include: PACKAGE_INCLUDE,
        orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      });
      return rows.map(toPackageDto);
    });
  }

  get(id: string): Promise<ServicePackageResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toPackageDto(await this.find(tx, id)));
  }

  create(dto: CreatePackageDto): Promise<ServicePackageResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.checkServices(tx, dto.services);
      const tenantId = RequestContext.requireTenantId();
      const row = await guardName(() =>
        tx.servicePackage.create({
          data: {
            tenantId,
            name: dto.name,
            description: dto.description ?? null,
            price: dto.price,
            validityDays: dto.validityDays ?? null,
            isActive: dto.isActive ?? true,
            sortOrder: dto.sortOrder ?? 0,
            createdById: RequestContext.principal()?.userId ?? null,
            services: { createMany: { data: serviceRows(dto.services) } },
          },
          include: PACKAGE_INCLUDE,
        }),
      );
      await this.audit.record(tx, {
        action: 'package.created',
        entityType: 'package',
        entityId: row.id,
        after: snapshot(row),
      });
      return toPackageDto(row);
    });
  }

  update(id: string, dto: UpdatePackageDto): Promise<ServicePackageResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      if (dto.services) {
        await this.checkServices(tx, dto.services);
        await tx.packageService.deleteMany({ where: { tenantId: before.tenantId, packageId: id } });
        await tx.packageService.createMany({
          data: serviceRows(dto.services).map((s) => ({
            ...s,
            tenantId: before.tenantId,
            packageId: id,
          })),
        });
      }
      const row = await guardName(() =>
        tx.servicePackage.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.price !== undefined ? { price: dto.price } : {}),
            ...(dto.validityDays !== undefined ? { validityDays: dto.validityDays } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          },
          include: PACKAGE_INCLUDE,
        }),
      );
      const diff = diffSnapshots(snapshot(before), snapshot(row));
      if (diff) {
        await this.audit.record(tx, {
          action: 'package.updated',
          entityType: 'package',
          entityId: id,
          ...diff,
        });
      }
      return toPackageDto(row);
    });
  }

  // --- For checkout and clients' packages ---------------------------------------

  /** An active package with its services, for a sale (422 UNKNOWN_PACKAGE otherwise). */
  async forSale(tx: Tx, id: string): Promise<PackageRow> {
    const row = await tx.servicePackage.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), isActive: true },
      include: PACKAGE_INCLUDE,
    });
    if (!row) throw businessRule('UNKNOWN_PACKAGE', 'This package is not for sale');
    return row;
  }

  async quote(tx: Tx, id: string): Promise<Quote> {
    const row = await this.forSale(tx, id);
    return { description: row.name, unitPrice: row.price.toFixed(2) };
  }

  private async find(tx: Tx, id: string): Promise<PackageRow> {
    const row = await tx.servicePackage.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: PACKAGE_INCLUDE,
    });
    if (!row) throw new NotFoundException('Package not found');
    return row;
  }

  private async checkServices(tx: Tx, services: readonly PackageServiceDto[]): Promise<void> {
    const ids = services.map((s) => s.serviceId);
    if (new Set(ids).size !== ids.length) {
      throw businessRule(
        'DUPLICATE_SERVICE',
        'List each service once, with its number of sessions',
      );
    }
    await this.services.assertExist(tx, ids);
  }
}

const serviceRows = (services: readonly PackageServiceDto[]) =>
  services.map((s, index) => ({ serviceId: s.serviceId, quantity: s.quantity, sortOrder: index }));

async function guardName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict('PACKAGE_NAME_TAKEN', 'A package with this name exists');
    }
    throw error;
  }
}

function snapshot(row: PackageRow) {
  return {
    name: row.name,
    description: row.description,
    price: row.price.toFixed(2),
    validityDays: row.validityDays,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    services: row.services.map((s) => `${s.quantity} × ${s.service.name}`).join(', '),
  };
}

export function toPackageDto(row: PackageRow): ServicePackageResponseDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: row.price.toFixed(2),
    validityDays: row.validityDays,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    services: row.services.map((s) => ({
      serviceId: s.serviceId,
      serviceName: s.service.name,
      quantity: s.quantity,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
