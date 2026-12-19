import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrincipalAccessService } from '../access-control/principal-access.service.js';
import { RoleAssignmentsService } from '../access-control/role-assignments.service.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  ListMembersQuery,
  MemberResponseDto,
  UpdateMemberAccessDto,
} from './dto/member.dto.js';
import { VerificationTokensService } from './identity/verification-tokens.service.js';
import { MemberPolicy } from './member-policy.js';
import { type MemberRow, accessSnapshot, memberSelect, toMemberDto } from './members.mapper.js';

type Tx = Prisma.TransactionClient;

/**
 * Members of the active business (tenant_memberships, membership_branches)
 * and their roles and branch access. All reads and writes run under RLS.
 *
 * Invariant BR-U7: a business always keeps at least one active owner. Every
 * change that could remove an owner locks the owner role row first, so
 * concurrent requests can't both remove "the other" last owner.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assignments: RoleAssignmentsService,
    private readonly access: PrincipalAccessService,
    private readonly branches: BranchesService,
    private readonly tokens: VerificationTokensService,
    private readonly audit: AuditService,
  ) {}

  list(query: ListMembersQuery): Promise<PaginatedResult<MemberResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const where: Prisma.TenantMembershipWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.status ? { status: query.status } : {}),
        ...(query.roleId ? { roles: { some: { roleId: query.roleId } } } : {}),
        ...(query.search
          ? {
              user: {
                OR: [
                  { fullName: { contains: query.search, mode: 'insensitive' } },
                  { email: { contains: query.search, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
      };
      const orderBy: Prisma.TenantMembershipOrderByWithRelationInput =
        query.sort === 'createdAt'
          ? { createdAt: query.order }
          : { user: { [query.sort === 'email' ? 'email' : 'fullName']: query.order } };
      // One transaction = one connection: run the queries one after another.
      const rows = await tx.tenantMembership.findMany({
        where,
        select: memberSelect,
        orderBy: [orderBy, { userId: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.tenantMembership.count({ where });
      return PaginatedResult.of(rows.map(toMemberDto), total, query);
    });
  }

  get(userId: string): Promise<MemberResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toMemberDto(await this.find(tx, userId)));
  }

  async updateAccess(userId: string, dto: UpdateMemberAccessDto): Promise<MemberResponseDto> {
    const principal = RequestContext.requirePrincipal();
    MemberPolicy.assertNotSelf(principal, userId);
    const tenantId = RequestContext.requireTenantId();

    const result = await this.prisma.withCurrentTenant(async (tx) => {
      const member = await this.find(tx, userId);
      const currentRoles = await this.assertCanManage(tx, member);

      if (dto.roleIds) {
        const nextRoles = await this.assignments.resolveRoles(tx, tenantId, dto.roleIds);
        this.assignments.assertCanGrant(
          principal.permissions,
          nextRoles.flatMap((r) => r.permissions),
        );
        const ownerRoleId = await this.assignments.lockOwnerRole(tx, tenantId);
        const losesOwner =
          currentRoles.some((r) => r.id === ownerRoleId) &&
          !nextRoles.some((r) => r.id === ownerRoleId);
        if (losesOwner && member.status === 'ACTIVE') {
          await this.assertNotLastOwner(tx, tenantId, ownerRoleId);
        }
        await this.assignments.setMemberRoles(tx, tenantId, userId, dto.roleIds, principal.userId);
      }

      if (dto.allBranches !== undefined || dto.branchIds !== undefined) {
        const allBranches = dto.allBranches ?? member.allBranches;
        const branchIds = allBranches
          ? []
          : (dto.branchIds ?? member.branches.map((b) => b.branch.id));
        await this.writeBranchAccess(tx, tenantId, userId, allBranches, branchIds);
      }

      const updated = await this.find(tx, userId);
      await this.audit.record(tx, {
        action: 'member.access-changed',
        entityType: 'member',
        entityId: userId,
        before: accessSnapshot(member),
        after: accessSnapshot(updated),
      });
      return toMemberDto(updated);
    });
    this.access.invalidateMember(tenantId, userId);
    return result;
  }

  suspend(userId: string): Promise<MemberResponseDto> {
    return this.changeStatus(userId, 'ACTIVE', 'SUSPENDED', 'member.suspended');
  }

  reactivate(userId: string): Promise<MemberResponseDto> {
    return this.changeStatus(userId, 'SUSPENDED', 'ACTIVE', 'member.reactivated');
  }

  /** Removes the person from the business (their account and other businesses are untouched). */
  async remove(userId: string): Promise<void> {
    const principal = RequestContext.requirePrincipal();
    MemberPolicy.assertNotSelf(principal, userId);
    const tenantId = RequestContext.requireTenantId();

    const removed = await this.prisma.withCurrentTenant(async (tx) => {
      const member = await this.find(tx, userId);
      await this.assertCanManage(tx, member);
      await this.guardOwnerRemoval(tx, tenantId, member);
      await tx.tenantMembership.delete({ where: { tenantId_userId: { tenantId, userId } } });
      await this.audit.record(tx, {
        action: member.status === 'INVITED' ? 'member.invitation-revoked' : 'member.removed',
        entityType: 'member',
        entityId: userId,
        before: { email: member.user.email, ...accessSnapshot(member) },
      });
      return member;
    });
    if (removed.status === 'INVITED') {
      await this.tokens.revokeOutstanding(userId, 'INVITATION', tenantId);
    }
    this.access.invalidateMember(tenantId, userId);
  }

  /**
   * The person who creates a business becomes its first owner, with access to
   * every branch. Runs inside the onboarding transaction (system connection).
   */
  async addFoundingOwner(
    tx: Tx,
    tenantId: string,
    userId: string,
    ownerRoleId: string,
  ): Promise<void> {
    await tx.tenantMembership.create({
      data: { tenantId, userId, status: 'ACTIVE', allBranches: true, joinedAt: new Date() },
    });
    await tx.userRole.create({ data: { tenantId, userId, roleId: ownerRoleId } });
  }

  /** Validates and writes a member's branch access (also used by invitations). */
  async writeBranchAccess(
    tx: Tx,
    tenantId: string,
    userId: string,
    allBranches: boolean,
    branchIds: readonly string[],
  ): Promise<void> {
    MemberPolicy.assertBranchesWithin(RequestContext.requirePrincipal(), allBranches, branchIds);
    if (!allBranches && branchIds.length === 0) {
      throw businessRule('NO_BRANCHES', 'Choose at least one branch, or allow all branches');
    }
    await this.branches.assertBranchesExist(tx, tenantId, branchIds);
    await tx.tenantMembership.update({
      where: { tenantId_userId: { tenantId, userId } },
      data: { allBranches },
    });
    await tx.membershipBranch.deleteMany({ where: { tenantId, userId } });
    if (!allBranches) {
      await tx.membershipBranch.createMany({
        data: [...new Set(branchIds)].map((branchId) => ({ tenantId, userId, branchId })),
      });
    }
  }

  /** 404 for members of other tenants and unknown users alike. */
  async find(tx: Tx, userId: string): Promise<MemberRow> {
    const member = await tx.tenantMembership.findUnique({
      where: { tenantId_userId: { tenantId: RequestContext.requireTenantId(), userId } },
      select: memberSelect,
    });
    if (!member) throw new NotFoundException('Member not found');
    return member;
  }

  /** The member's current roles, after checking the principal may manage them. */
  async assertCanManage(tx: Tx, member: MemberRow) {
    const roles = await this.assignments.resolveRoles(
      tx,
      RequestContext.requireTenantId(),
      member.roles.map((r) => r.role.id),
    );
    MemberPolicy.assertCanManage(RequestContext.requirePrincipal(), {
      roles,
      allBranches: member.allBranches,
      branchIds: member.branches.map((b) => b.branch.id),
    });
    return roles;
  }

  private async changeStatus(
    userId: string,
    from: 'ACTIVE' | 'SUSPENDED',
    to: 'ACTIVE' | 'SUSPENDED',
    action: string,
  ): Promise<MemberResponseDto> {
    const principal = RequestContext.requirePrincipal();
    MemberPolicy.assertNotSelf(principal, userId);
    const tenantId = RequestContext.requireTenantId();

    const result = await this.prisma.withCurrentTenant(async (tx) => {
      const member = await this.find(tx, userId);
      await this.assertCanManage(tx, member);
      if (member.status === to) return toMemberDto(member);
      if (member.status !== from) {
        throw businessRule(
          'INVALID_STATUS',
          member.status === 'INVITED'
            ? 'This person has not accepted their invitation yet'
            : `Only ${from.toLowerCase()} members can be ${to === 'ACTIVE' ? 'reactivated' : 'suspended'}`,
        );
      }
      if (to === 'SUSPENDED') await this.guardOwnerRemoval(tx, tenantId, member);
      const updated = await tx.tenantMembership.update({
        where: { tenantId_userId: { tenantId, userId } },
        data: { status: to },
        select: memberSelect,
      });
      await this.audit.record(tx, {
        action,
        entityType: 'member',
        entityId: userId,
        before: { status: from },
        after: { status: to },
      });
      return toMemberDto(updated);
    });
    this.access.invalidateMember(tenantId, userId);
    return result;
  }

  /** LAST_OWNER unless the business keeps another active owner without this member. */
  private async guardOwnerRemoval(tx: Tx, tenantId: string, member: MemberRow): Promise<void> {
    if (member.status !== 'ACTIVE') return;
    const ownerRoleId = await this.assignments.lockOwnerRole(tx, tenantId);
    if (await this.assignments.isOwner(tx, tenantId, member.userId, ownerRoleId)) {
      await this.assertNotLastOwner(tx, tenantId, ownerRoleId);
    }
  }

  private async assertNotLastOwner(tx: Tx, tenantId: string, ownerRoleId: string) {
    if ((await this.assignments.countActiveOwners(tx, tenantId, ownerRoleId)) <= 1) {
      throw businessRule(
        'LAST_OWNER',
        'A business must always have at least one active owner. Make someone else an owner first.',
      );
    }
  }
}
