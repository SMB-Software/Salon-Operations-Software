import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { conflict } from '../../common/errors/reasoned.exception.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma, ServiceCategory } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  CategoryResponseDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/service.dto.js';

type Tx = Prisma.TransactionClient;

/** Service categories: names are unique per business; deleting one uncategorises its services. */
@Injectable()
export class ServiceCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<CategoryResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const rows = await tx.serviceCategory.findMany({
        where: { tenantId },
        include: { _count: { select: { services: { where: { deletedAt: null } } } } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return rows.map((row) => toCategoryDto(row, row._count.services));
    });
  }

  create(dto: CreateCategoryDto): Promise<CategoryResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const category = await this.write(() =>
        tx.serviceCategory.create({
          data: { ...dto, tenantId: RequestContext.requireTenantId() },
        }),
      );
      await this.audit.record(tx, {
        action: 'service-category.created',
        entityType: 'service-category',
        entityId: category.id,
        after: { name: category.name },
      });
      return toCategoryDto(category, 0);
    });
  }

  update(id: string, dto: UpdateCategoryDto): Promise<CategoryResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      const updated = await this.write(() =>
        tx.serviceCategory.update({ where: { id }, data: dto }),
      );
      const diff = diffSnapshots(before, { ...dto });
      if (diff) {
        await this.audit.record(tx, {
          action: 'service-category.updated',
          entityType: 'service-category',
          entityId: id,
          ...diff,
        });
      }
      const count = await tx.service.count({ where: { categoryId: id, deletedAt: null } });
      return toCategoryDto(updated, count);
    });
  }

  remove(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const category = await this.find(tx, id);
      // Deleted services keep history, so they are uncategorised too.
      const moved = await tx.service.updateMany({
        where: { tenantId: category.tenantId, categoryId: id },
        data: { categoryId: null },
      });
      await tx.serviceCategory.delete({ where: { id } });
      await this.audit.record(tx, {
        action: 'service-category.deleted',
        entityType: 'service-category',
        entityId: id,
        before: { name: category.name },
        metadata: { uncategorisedServices: moved.count },
      });
    });
  }

  private async write<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('CATEGORY_NAME_TAKEN', 'A category with this name already exists');
      }
      throw error;
    }
  }

  private async find(tx: Tx, id: string): Promise<ServiceCategory> {
    const category = await tx.serviceCategory.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
    });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }
}

function toCategoryDto(category: ServiceCategory, serviceCount: number): CategoryResponseDto {
  return {
    id: category.id,
    name: category.name,
    sortOrder: category.sortOrder,
    serviceCount,
  };
}
