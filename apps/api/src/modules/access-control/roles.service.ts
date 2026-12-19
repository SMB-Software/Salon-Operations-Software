import { Injectable, NotFoundException } from '@nestjs/common';
import { OWNER_ROLE_KEY, SYSTEM_TENANT_ROLES } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateRoleDto, RoleResponseDto, UpdateRoleDto } from './dto/role.dto.js';
import { PrincipalAccessService } from './principal-access.service.js';
import { RoleAssignmentsService } from './role-assignments.service.js';
import {
  TENANT_PERMISSION_KEYS,
  isTenantPermission,
  sortPermissionKeys,
} from './tenant-permissions.js';

type Tx = Prisma.TransactionClient;

const roleSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  isSystem: true,
  createdAt: true,
  updatedAt: true,
  permissions: { select: { permission: { select: { key: true } } } },
  _count: { select: { userRoles: true } },
} as const satisfies Prisma.RoleSelect;

type RoleRow = Prisma.RoleGetPayload<{ select: typeof roleSelect }>;

/** "Front Desk Lead!" → "front-desk-lead". Always matches roles_key_format. */
export function roleKeyFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  // Names in Sinhala or Tamil script have no ASCII letters: fall back to "role".
  return /^[a-z]/.test(slug) ? slug : `role-${slug}`.replace(/-+$/, '');
}

/**
 * Tenant roles: the system roles copied in at onboarding plus custom roles.
 * Rules: system roles can't be deleted; the Business Owner role's permissions
 * can't be edited (it always holds all of them); roles in use can't be
 * deleted; nobody grants permissions they don't hold.
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assignments: RoleAssignmentsService,
    private readonly access: PrincipalAccessService,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<RoleResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const rows = await tx.role.findMany({
        where: { tenantId: RequestContext.requireTenantId() },
        select: roleSelect,
        orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
      });
      return rows.map(toRoleDto);
    });
  }

  get(id: string): Promise<RoleResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toRoleDto(await this.find(tx, id)));
  }

  create(dto: CreateRoleDto): Promise<RoleResponseDto> {
    const principal = RequestContext.requirePrincipal();
    this.assignments.assertCanGrant(principal.permissions, dto.permissions);

    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      await this.assertNameFree(tx, tenantId, dto.name);
      const key = await this.freeKey(tx, tenantId, roleKeyFromName(dto.name));
      const role = await tx.role.create({
        data: { tenantId, key, name: dto.name, description: dto.description ?? null },
      });
      await this.writePermissions(tx, tenantId, role.id, dto.permissions);
      const created = await this.find(tx, role.id);
      await this.audit.record(tx, {
        action: 'role.created',
        entityType: 'role',
        entityId: role.id,
        after: { name: created.name, key, permissions: sortPermissionKeys(dto.permissions) },
      });
      return toRoleDto(created);
    });
  }

  async update(id: string, dto: UpdateRoleDto): Promise<RoleResponseDto> {
    const principal = RequestContext.requirePrincipal();
    const tenantId = RequestContext.requireTenantId();

    const result = await this.prisma.withCurrentTenant(async (tx) => {
      const role = await this.find(tx, id);
      const isOwner = role.isSystem && role.key === OWNER_ROLE_KEY;
      const currentPermissions = permissionKeysOf(role);

      let nextPermissions = currentPermissions;
      if (dto.permissions !== undefined) {
        const wanted = sortPermissionKeys(dto.permissions);
        if (isOwner) {
          if (wanted.length !== TENANT_PERMISSION_KEYS.length) {
            throw businessRule(
              'OWNER_ROLE_LOCKED',
              'The Business Owner role always has every permission',
            );
          }
        } else {
          const changed = symmetricDifference(currentPermissions, wanted);
          this.assignments.assertCanGrant(principal.permissions, changed);
          nextPermissions = wanted;
        }
      }
      if (dto.name !== undefined && dto.name.toLowerCase() !== role.name.toLowerCase()) {
        await this.assertNameFree(tx, tenantId, dto.name, id);
      }

      await tx.role.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
        },
      });
      if (nextPermissions !== currentPermissions) {
        await tx.rolePermission.deleteMany({ where: { tenantId, roleId: id } });
        await this.writePermissions(tx, tenantId, id, nextPermissions);
      }

      const updated = await this.find(tx, id);
      const before = {
        name: role.name,
        description: role.description,
        permissions: currentPermissions,
      };
      const after = {
        name: updated.name,
        description: updated.description,
        permissions: permissionKeysOf(updated),
      };
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await this.audit.record(tx, {
          action: 'role.updated',
          entityType: 'role',
          entityId: id,
          before,
          after,
        });
      }
      return toRoleDto(updated);
    });
    // Every member holding the role is affected. After commit, so a request
    // racing the transaction can't re-cache the old permissions.
    this.access.invalidateTenant(tenantId);
    return result;
  }

  remove(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const role = await this.find(tx, id);
      if (role.isSystem) {
        throw businessRule('SYSTEM_ROLE', 'System roles can be renamed but not deleted');
      }
      if (role._count.userRoles > 0) {
        throw conflict('ROLE_IN_USE', 'Remove this role from every member before deleting it');
      }
      await tx.role.delete({ where: { id } });
      await this.audit.record(tx, {
        action: 'role.deleted',
        entityType: 'role',
        entityId: id,
        before: { name: role.name, key: role.key, permissions: permissionKeysOf(role) },
      });
    });
  }

  /**
   * Copies the system role definitions into a new tenant (onboarding).
   * Runs inside the onboarding transaction. Returns role ids by key.
   */
  async seedSystemRoles(tx: Tx, tenantId: string): Promise<Map<string, string>> {
    const catalog = await tx.permission.findMany({
      where: { scope: 'TENANT' },
      select: { id: true, key: true },
    });
    const idByKey = new Map(catalog.map((p) => [p.key, p.id]));
    const missing = TENANT_PERMISSION_KEYS.filter((k) => !idByKey.has(k));
    if (missing.length) {
      throw new Error(
        `Permission catalog is not seeded (missing ${missing.join(', ')}). Run pnpm db:seed.`,
      );
    }

    const roleIds = new Map<string, string>();
    for (const definition of SYSTEM_TENANT_ROLES) {
      const role = await tx.role.create({
        data: {
          tenantId,
          key: definition.key,
          name: definition.name,
          description: definition.description,
          isSystem: true,
        },
        select: { id: true },
      });
      const keys: readonly string[] =
        definition.permissions === 'ALL' ? TENANT_PERMISSION_KEYS : definition.permissions;
      await tx.rolePermission.createMany({
        data: keys.map((key) => ({ tenantId, roleId: role.id, permissionId: idByKey.get(key)! })),
      });
      roleIds.set(definition.key, role.id);
    }
    return roleIds;
  }

  private async find(tx: Tx, id: string): Promise<RoleRow> {
    const role = await tx.role.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      select: roleSelect,
    });
    if (!role) throw new NotFoundException('Role not found');
    return role;
  }

  private async writePermissions(tx: Tx, tenantId: string, roleId: string, keys: string[]) {
    if (!keys.length) return;
    const permissions = await tx.permission.findMany({
      where: { key: { in: keys }, scope: 'TENANT' },
      select: { id: true },
    });
    await tx.rolePermission.createMany({
      data: permissions.map((p) => ({ tenantId, roleId, permissionId: p.id })),
    });
  }

  private async assertNameFree(tx: Tx, tenantId: string, name: string, exceptId?: string) {
    const clash = await tx.role.findFirst({
      where: {
        tenantId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw conflict('ROLE_NAME_TAKEN', 'A role with this name already exists');
  }

  private async freeKey(tx: Tx, tenantId: string, base: string): Promise<string> {
    const taken = new Set(
      (
        await tx.role.findMany({
          where: { tenantId, key: { startsWith: base } },
          select: { key: true },
        })
      ).map((r) => r.key),
    );
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) {
      const candidate = `${base}-${n}`;
      if (!taken.has(candidate)) return candidate;
    }
  }
}

function permissionKeysOf(role: RoleRow): string[] {
  if (role.isSystem && role.key === OWNER_ROLE_KEY) return [...TENANT_PERMISSION_KEYS];
  return sortPermissionKeys(
    role.permissions.map((p) => p.permission.key).filter(isTenantPermission),
  );
}

function symmetricDifference(a: string[], b: string[]): string[] {
  const left = new Set(a);
  const right = new Set(b);
  return [...a.filter((k) => !right.has(k)), ...b.filter((k) => !left.has(k))];
}

export function toRoleDto(role: RoleRow): RoleResponseDto {
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    isOwner: role.isSystem && role.key === OWNER_ROLE_KEY,
    permissions: permissionKeysOf(role),
    memberCount: role._count.userRoles,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}
