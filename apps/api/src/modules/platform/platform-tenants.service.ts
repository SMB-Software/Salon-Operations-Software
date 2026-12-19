import { Injectable, NotFoundException } from '@nestjs/common';
import { OWNER_ROLE_KEY, type PlatformTenant, type TenantStatus } from '@salon/shared';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { SystemPrismaService } from '../../database/system-prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrincipalAccessService } from '../access-control/principal-access.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ListPlatformTenantsQuery } from './dto/platform-tenant.dto.js';

const tenantSelect = {
  id: true,
  name: true,
  slug: true,
  status: true,
  statusReason: true,
  statusChangedAt: true,
  countryCode: true,
  currencyCode: true,
  createdAt: true,
  _count: {
    select: {
      memberships: { where: { status: 'ACTIVE' } },
      branches: { where: { deletedAt: null } },
    },
  },
  memberships: {
    where: {
      status: 'ACTIVE',
      roles: { some: { role: { key: OWNER_ROLE_KEY, isSystem: true } } },
    },
    select: { user: { select: { fullName: true, email: true } } },
    take: 5,
  },
} satisfies Prisma.TenantSelect;

type TenantRow = Prisma.TenantGetPayload<{ select: typeof tenantSelect }>;

/**
 * Platform staff view of all businesses (FR-1 support, suspension). Runs on
 * the system connection: platform staff act across tenants by design, and
 * every change is audited against the affected tenant.
 */
@Injectable()
export class PlatformTenantsService {
  constructor(
    private readonly system: SystemPrismaService,
    private readonly access: PrincipalAccessService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListPlatformTenantsQuery): Promise<PaginatedResult<PlatformTenant>> {
    const where: Prisma.TenantWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.system.tenant.findMany({
        where,
        select: tenantSelect,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      }),
      this.system.tenant.count({ where }),
    ]);
    return PaginatedResult.of(rows.map(toPlatformTenant), total, query);
  }

  async get(id: string): Promise<PlatformTenant> {
    const row = await this.system.tenant.findFirst({
      where: { id, deletedAt: null },
      select: tenantSelect,
    });
    if (!row) throw new NotFoundException('Business not found');
    return toPlatformTenant(row);
  }

  suspend(id: string, reason: string): Promise<PlatformTenant> {
    return this.setStatus(id, 'SUSPENDED', reason);
  }

  reactivate(id: string): Promise<PlatformTenant> {
    return this.setStatus(id, 'ACTIVE', null);
  }

  private async setStatus(
    id: string,
    status: TenantStatus,
    reason: string | null,
  ): Promise<PlatformTenant> {
    const result = await this.system.transaction(async (tx) => {
      const tenant = await tx.tenant.findFirst({ where: { id, deletedAt: null } });
      if (!tenant) throw new NotFoundException('Business not found');
      if (tenant.status === 'CLOSED') {
        throw businessRule('TENANT_CLOSED', 'A closed business cannot change status');
      }
      if (tenant.status === status) return { changed: false };

      await tx.tenant.update({
        where: { id },
        data: { status, statusReason: reason, statusChangedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: status === 'SUSPENDED' ? 'tenant.suspended' : 'tenant.reactivated',
        entityType: 'tenant',
        entityId: id,
        tenantId: id,
        before: { status: tenant.status },
        after: { status },
        ...(reason ? { metadata: { reason } } : {}),
      });
      return { changed: true };
    });
    // Members' cached access ends (or resumes) with the next request.
    if (result.changed) this.access.invalidateTenant(id);
    return this.get(id);
  }
}

function toPlatformTenant(row: TenantRow): PlatformTenant {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    statusReason: row.statusReason,
    statusChangedAt: row.statusChangedAt?.toISOString() ?? null,
    countryCode: row.countryCode,
    currencyCode: row.currencyCode,
    memberCount: row._count.memberships,
    branchCount: row._count.branches,
    owners: row.memberships.map((m) => ({ fullName: m.user.fullName, email: m.user.email })),
    createdAt: row.createdAt.toISOString(),
  };
}
