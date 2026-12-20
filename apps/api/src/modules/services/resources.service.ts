import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma, Resource } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  CreateResourceDto,
  ListResourcesQuery,
  ResourceResponseDto,
  UpdateResourceDto,
} from './dto/service.dto.js';

type Tx = Prisma.TransactionClient;

/**
 * Rooms, chairs, beds and equipment (G-1). Each belongs to one branch and can
 * be booked by one appointment line at a time (enforced by the database).
 */
@Injectable()
export class ResourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
  ) {}

  list(query: ListResourcesQuery): Promise<ResourceResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      if (query.branchId && allowed && !allowed.includes(query.branchId)) return [];
      const rows = await tx.resource.findMany({
        where: {
          tenantId: RequestContext.requireTenantId(),
          deletedAt: null,
          ...(query.branchId
            ? { branchId: query.branchId }
            : allowed
              ? { branchId: { in: [...allowed] } }
              : {}),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toResourceDto);
    });
  }

  create(dto: CreateResourceDto): Promise<ResourceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.branches.requireAccessible(tx, dto.branchId);
      RequestContext.assertBranchAccess(dto.branchId);
      const resource = await tx.resource.create({
        data: { ...dto, tenantId: RequestContext.requireTenantId() },
      });
      await this.audit.record(tx, {
        action: 'resource.created',
        entityType: 'resource',
        entityId: resource.id,
        after: { name: resource.name, type: resource.type, branchId: resource.branchId },
      });
      return toResourceDto(resource);
    });
  }

  update(id: string, dto: UpdateResourceDto): Promise<ResourceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      RequestContext.assertBranchAccess(before.branchId);
      const updated = await tx.resource.update({ where: { id }, data: dto });
      const diff = diffSnapshots(before, { ...dto });
      if (diff) {
        await this.audit.record(tx, {
          action: 'resource.updated',
          entityType: 'resource',
          entityId: id,
          ...diff,
        });
      }
      return toResourceDto(updated);
    });
  }

  /** Soft delete; services stop using it. Existing bookings keep their resource. */
  remove(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const resource = await this.find(tx, id);
      RequestContext.assertBranchAccess(resource.branchId);
      await tx.resource.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await tx.serviceResource.deleteMany({
        where: { tenantId: resource.tenantId, resourceId: id },
      });
      await this.audit.record(tx, {
        action: 'resource.deleted',
        entityType: 'resource',
        entityId: id,
        before: { name: resource.name },
      });
    });
  }

  /** Active resources of a branch (for availability). */
  activeAtBranch(tx: Tx, branchId: string): Promise<Resource[]> {
    return tx.resource.findMany({
      where: {
        tenantId: RequestContext.requireTenantId(),
        branchId,
        isActive: true,
        deletedAt: null,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  /** 422 UNKNOWN_RESOURCE unless every id is an active resource at `branchId`. */
  async requireAtBranch(
    tx: Tx,
    branchId: string,
    ids: readonly string[],
  ): Promise<Map<string, Resource>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await tx.resource.findMany({
      where: {
        id: { in: unique },
        tenantId: RequestContext.requireTenantId(),
        branchId,
        isActive: true,
        deletedAt: null,
      },
    });
    if (rows.length !== unique.length) {
      throw businessRule(
        'UNKNOWN_RESOURCE',
        'One or more resources are not available at this branch',
      );
    }
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async find(tx: Tx, id: string): Promise<Resource> {
    const resource = await tx.resource.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), deletedAt: null },
    });
    if (!resource || !RequestContext.canAccessBranch(resource.branchId)) {
      throw new NotFoundException('Resource not found');
    }
    return resource;
  }
}

export function toResourceDto(resource: Resource): ResourceResponseDto {
  return {
    id: resource.id,
    branchId: resource.branchId,
    name: resource.name,
    type: resource.type,
    isActive: resource.isActive,
    createdAt: resource.createdAt.toISOString(),
    updatedAt: resource.updatedAt.toISOString(),
  };
}
