import { Injectable } from '@nestjs/common';
import { OWNER_ROLE_KEY } from '@salon/shared';
import { TtlCache } from '../../common/cache/ttl-cache.js';
import type { TenantRegion } from '../../common/context/request-context.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { TENANT_PERMISSION_KEYS, isTenantPermission } from './tenant-permissions.js';

/** What a member may do in one tenant. */
export interface TenantAccess {
  permissions: ReadonlySet<string>;
  branchAccess: 'ALL' | readonly string[];
  roleNames: string[];
  region: TenantRegion;
}

/**
 * Resolves a member's effective permissions and branch access in a tenant
 * (docs/08-authentication-authorization.md):
 *
 *  - only an ACTIVE membership in an ACTIVE tenant grants anything;
 *  - permissions = union of the member's roles' permissions, restricted to
 *    TENANT-scope catalog keys; the Business Owner role always means every
 *    tenant permission, including ones added by later phases;
 *  - branch access = all branches, or the membership's branch list.
 *
 * Loaded through RLS (withTenant), so a forged tenant id resolves to nothing.
 * Cached per process for AUTH_CACHE_TTL_MS; the modules that change roles,
 * memberships or tenants invalidate the cache for immediate effect locally.
 */
@Injectable()
export class PrincipalAccessService {
  private readonly cache: TtlCache<TenantAccess | null>;

  constructor(
    private readonly prisma: PrismaService,
    config: AppConfigService,
  ) {
    this.cache = new TtlCache(config.get('AUTH_CACHE_TTL_MS'));
  }

  load(tenantId: string, userId: string): Promise<TenantAccess | null> {
    return this.cache.getOrLoad(`${tenantId}:${userId}`, () => this.query(tenantId, userId));
  }

  invalidateMember(tenantId: string, userId: string): void {
    this.cache.delete(`${tenantId}:${userId}`);
  }

  invalidateTenant(tenantId: string): void {
    this.cache.deleteByPrefix(`${tenantId}:`);
  }

  private query(tenantId: string, userId: string): Promise<TenantAccess | null> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const membership = await tx.tenantMembership.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
        select: {
          status: true,
          allBranches: true,
          tenant: {
            select: { status: true, deletedAt: true, countryCode: true, timezone: true },
          },
          roles: {
            select: {
              role: {
                select: {
                  key: true,
                  name: true,
                  isSystem: true,
                  permissions: { select: { permission: { select: { key: true } } } },
                },
              },
            },
          },
          branches: { select: { branchId: true, branch: { select: { deletedAt: true } } } },
        },
      });
      if (
        !membership ||
        membership.status !== 'ACTIVE' ||
        membership.tenant.status !== 'ACTIVE' ||
        membership.tenant.deletedAt
      ) {
        return null;
      }

      const roles = membership.roles.map((r) => r.role);
      const isOwner = roles.some((r) => r.isSystem && r.key === OWNER_ROLE_KEY);
      const permissions = new Set<string>(
        isOwner
          ? TENANT_PERMISSION_KEYS
          : roles
              .flatMap((r) => r.permissions.map((p) => p.permission.key))
              .filter(isTenantPermission),
      );
      const branchAccess = membership.allBranches
        ? ('ALL' as const)
        : membership.branches.filter((b) => !b.branch.deletedAt).map((b) => b.branchId);

      return {
        permissions,
        branchAccess,
        roleNames: roles.map((r) => r.name),
        region: {
          countryCode: membership.tenant.countryCode,
          timezone: membership.tenant.timezone,
        },
      };
    });
  }
}
