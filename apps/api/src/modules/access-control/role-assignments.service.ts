import { ForbiddenException, Injectable } from '@nestjs/common';
import { OWNER_ROLE_KEY, type RoleSummary } from '@salon/shared';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { TENANT_PERMISSION_KEYS, isTenantPermission } from './tenant-permissions.js';

export interface ResolvedRole extends RoleSummary {
  isOwner: boolean;
  /** Effective tenant permission keys (every key for the owner role). */
  permissions: string[];
}

type Tx = Prisma.TransactionClient;

/**
 * Role assignments (`user_roles`, owned by this module) and the rules around
 * them. Callers pass their transaction so checks and writes are atomic.
 */
@Injectable()
export class RoleAssignmentsService {
  /** Roles of the tenant by id, with effective permissions. 422 if any id is unknown. */
  async resolveRoles(tx: Tx, tenantId: string, roleIds: string[]): Promise<ResolvedRole[]> {
    const unique = [...new Set(roleIds)];
    const rows = await tx.role.findMany({
      where: { tenantId, id: { in: unique } },
      select: {
        id: true,
        key: true,
        name: true,
        isSystem: true,
        permissions: { select: { permission: { select: { key: true } } } },
      },
    });
    if (rows.length !== unique.length) {
      throw businessRule('UNKNOWN_ROLE', 'One or more roles do not exist');
    }
    return rows.map((row) => {
      const isOwner = row.isSystem && row.key === OWNER_ROLE_KEY;
      return {
        id: row.id,
        key: row.key,
        name: row.name,
        isOwner,
        permissions: isOwner
          ? [...TENANT_PERMISSION_KEYS]
          : row.permissions.map((p) => p.permission.key).filter(isTenantPermission),
      };
    });
  }

  /**
   * Anti-escalation: an actor may only grant (or take away) permissions they
   * hold themselves. The owner holds every permission, so owners can do anything.
   */
  assertCanGrant(actorPermissions: ReadonlySet<string>, permissions: Iterable<string>): void {
    for (const key of permissions) {
      if (!actorPermissions.has(key)) {
        throw new ForbiddenException(
          'You can only grant or remove permissions that you hold yourself',
        );
      }
    }
  }

  /**
   * Locks the tenant's owner role row (SELECT ... FOR UPDATE) and returns its
   * id. Every change that could remove an owner takes this lock first, so two
   * concurrent requests can't each remove "the other" last owner.
   */
  async lockOwnerRole(tx: Tx, tenantId: string): Promise<string> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM roles
       WHERE tenant_id = ${tenantId}::uuid AND key = ${OWNER_ROLE_KEY} AND is_system
       FOR UPDATE`;
    const id = rows[0]?.id;
    if (!id) throw new Error(`Tenant ${tenantId} has no owner role`);
    return id;
  }

  /** Members holding the owner role whose membership and account are active. */
  countActiveOwners(tx: Tx, tenantId: string, ownerRoleId: string): Promise<number> {
    return tx.userRole.count({
      where: {
        tenantId,
        roleId: ownerRoleId,
        membership: { status: 'ACTIVE', user: { status: 'ACTIVE', deletedAt: null } },
      },
    });
  }

  /** Whether `userId` currently holds the owner role. */
  async isOwner(tx: Tx, tenantId: string, userId: string, ownerRoleId: string): Promise<boolean> {
    const row = await tx.userRole.findUnique({
      where: { tenantId_userId_roleId: { tenantId, userId, roleId: ownerRoleId } },
      select: { roleId: true },
    });
    return row !== null;
  }

  /** Replaces a member's roles. */
  async setMemberRoles(
    tx: Tx,
    tenantId: string,
    userId: string,
    roleIds: string[],
    assignedById: string | null,
  ): Promise<void> {
    const wanted = new Set(roleIds);
    const current = await tx.userRole.findMany({
      where: { tenantId, userId },
      select: { roleId: true },
    });
    const currentIds = new Set(current.map((r) => r.roleId));
    const removed = [...currentIds].filter((id) => !wanted.has(id));
    const added = [...wanted].filter((id) => !currentIds.has(id));
    if (removed.length) {
      await tx.userRole.deleteMany({ where: { tenantId, userId, roleId: { in: removed } } });
    }
    if (added.length) {
      await tx.userRole.createMany({
        data: added.map((roleId) => ({ tenantId, userId, roleId, assignedById })),
      });
    }
  }
}
