import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import type { AcceptInvitePreview } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import { SystemPrismaService } from '../../database/system-prisma.service.js';
import type { User } from '../../generated/prisma/client.js';
import { PrincipalAccessService } from '../access-control/principal-access.service.js';
import { RoleAssignmentsService } from '../access-control/role-assignments.service.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import type { InviteMemberDto, MemberResponseDto } from './dto/member.dto.js';
import { IdentityService } from './identity/identity.service.js';
import { PasswordService } from './identity/password.service.js';
import {
  INVALID_TOKEN_MESSAGE,
  VerificationTokensService,
} from './identity/verification-tokens.service.js';
import { accessSnapshot, memberSelect, toMemberDto } from './members.mapper.js';
import { MembersService } from './members.service.js';

export interface AcceptedInvitation {
  user: User;
  tenantId: string;
  tenantName: string;
  /** The account was created by this acceptance (so the person can be signed in). */
  newAccount: boolean;
}

/**
 * Invitations: a membership in status INVITED plus a single-use emailed token
 * (72 h). Accepting activates the membership and, for people without an
 * account yet, sets their password.
 *
 * The invite response is the same whether or not the email already has an
 * account elsewhere on the platform (BR-T5, no enumeration).
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly system: SystemPrismaService,
    private readonly identity: IdentityService,
    private readonly tokens: VerificationTokensService,
    private readonly passwords: PasswordService,
    private readonly assignments: RoleAssignmentsService,
    private readonly members: MembersService,
    private readonly access: PrincipalAccessService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  async invite(dto: InviteMemberDto): Promise<MemberResponseDto> {
    const principal = RequestContext.requirePrincipal();
    const tenantId = RequestContext.requireTenantId();

    // Validate before creating anything global.
    await this.prisma.withCurrentTenant(async (tx) => {
      const roles = await this.assignments.resolveRoles(tx, tenantId, dto.roleIds);
      this.assignments.assertCanGrant(
        principal.permissions,
        roles.flatMap((r) => r.permissions),
      );
    });

    let user = await this.identity.findOrCreatePending(dto.email, dto.fullName);
    if (!user.passwordHash && !user.fullName) {
      // Pending account from an unfinished sign-up: adopt the inviter's spelling of the name.
      user = await this.identity.updateProfile(user.id, { fullName: dto.fullName });
    }
    const userId = user.id;

    const { member, tenantName } = await this.prisma.withCurrentTenant(async (tx) => {
      const existing = await tx.tenantMembership.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
        select: { status: true },
      });
      if (existing) {
        throw conflict(
          existing.status === 'INVITED' ? 'ALREADY_INVITED' : 'ALREADY_MEMBER',
          existing.status === 'INVITED'
            ? 'This person already has a pending invitation. Resend it instead.'
            : 'This person is already a member of the business',
        );
      }
      await tx.tenantMembership.create({
        data: { tenantId, userId, status: 'INVITED', invitedAt: new Date() },
      });
      await this.assignments.setMemberRoles(tx, tenantId, userId, dto.roleIds, principal.userId);
      await this.members.writeBranchAccess(
        tx,
        tenantId,
        userId,
        dto.allBranches,
        dto.branchIds ?? [],
      );
      const created = await this.members.find(tx, userId);
      await this.audit.record(tx, {
        action: 'member.invited',
        entityType: 'member',
        entityId: userId,
        after: { email: user.email, ...accessSnapshot(created) },
      });
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { name: true },
      });
      return { member: created, tenantName: tenant.name };
    });

    await this.sendInvitation(user, tenantId, tenantName);
    return toMemberDto(member);
  }

  async resend(userId: string): Promise<MemberResponseDto> {
    const tenantId = RequestContext.requireTenantId();
    const { member, tenantName } = await this.prisma.withCurrentTenant(async (tx) => {
      const found = await this.members.find(tx, userId);
      if (found.status !== 'INVITED') {
        throw businessRule('NOT_INVITED', 'This person has already accepted the invitation');
      }
      await this.members.assertCanManage(tx, found);
      if (!(await this.tokens.withinRateLimit(userId, 'INVITATION'))) {
        throw new HttpException(
          'This invitation was sent several times in the last hour. Try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await tx.tenantMembership.update({
        where: { tenantId_userId: { tenantId, userId } },
        data: { invitedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: 'member.invitation-resent',
        entityType: 'member',
        entityId: userId,
      });
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { name: true },
      });
      const refreshed = await tx.tenantMembership.findUniqueOrThrow({
        where: { tenantId_userId: { tenantId, userId } },
        select: memberSelect,
      });
      return { member: refreshed, tenantName: tenant.name };
    });

    await this.tokens.revokeOutstanding(userId, 'INVITATION', tenantId);
    const account = await this.identity.findById(userId);
    if (!account) throw new NotFoundException('Member not found');
    await this.sendInvitation(account, tenantId, tenantName);
    return toMemberDto(member);
  }

  /** Cancels a pending invitation. */
  async revoke(userId: string): Promise<void> {
    await this.prisma.withCurrentTenant(async (tx) => {
      const member = await this.members.find(tx, userId);
      if (member.status !== 'INVITED') {
        throw businessRule('NOT_INVITED', 'Only pending invitations can be cancelled');
      }
    });
    await this.members.remove(userId);
  }

  /** What the accept page shows before the person commits. Does not consume the token. */
  async preview(token: string): Promise<AcceptInvitePreview> {
    const resolved = await this.resolve(token);
    return {
      email: resolved.user.email,
      fullName: resolved.user.fullName,
      tenantName: resolved.tenantName,
      requiresPassword: !resolved.user.passwordHash,
    };
  }

  /**
   * Accepts an invitation in one system transaction: consumes the token,
   * activates the account (new people choose a password here; the link
   * proves the email address) and activates the membership.
   */
  async accept(
    token: string,
    input: { password?: string; fullName?: string },
  ): Promise<AcceptedInvitation> {
    const { user, tenantId, tenantName } = await this.resolve(token);
    const newAccount = !user.passwordHash;
    let passwordHash: string | undefined;
    if (newAccount) {
      if (!input.password) {
        throw businessRule('PASSWORD_REQUIRED', 'Choose a password to create your account');
      }
      this.passwords.assertAcceptable(input.password, user.email);
      passwordHash = await this.passwords.hash(input.password);
    }

    const activated = await this.system.transaction(async (tx) => {
      await this.tokens.consume(token, 'INVITATION', tx);
      const membership = await tx.tenantMembership.findUnique({
        where: { tenantId_userId: { tenantId, userId: user.id } },
        select: { status: true },
      });
      if (membership?.status !== 'INVITED') {
        throw businessRule('INVALID_TOKEN', INVALID_TOKEN_MESSAGE);
      }
      const now = new Date();
      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: newAccount
          ? {
              passwordHash,
              passwordChangedAt: now,
              status: 'ACTIVE',
              emailVerifiedAt: user.emailVerifiedAt ?? now,
              ...(input.fullName ? { fullName: input.fullName } : {}),
            }
          : { emailVerifiedAt: user.emailVerifiedAt ?? now },
      });
      await tx.tenantMembership.update({
        where: { tenantId_userId: { tenantId, userId: user.id } },
        data: { status: 'ACTIVE', joinedAt: now },
      });
      await this.audit.record(tx, {
        action: 'member.joined',
        entityType: 'member',
        entityId: user.id,
        tenantId,
        actor: { userId: user.id, fullName: updatedUser.fullName, email: user.email },
        metadata: { newAccount },
      });
      return updatedUser;
    });

    this.access.invalidateMember(tenantId, user.id);
    return { user: activated, tenantId, tenantName, newAccount };
  }

  /** The invitation behind a token, or 422 INVALID_TOKEN (unknown, used, expired, revoked). */
  private async resolve(token: string) {
    const invalid = businessRule('INVALID_TOKEN', INVALID_TOKEN_MESSAGE);
    const row = await this.tokens.peek(token, 'INVITATION');
    if (!row?.tenantId) throw invalid;
    const membership = await this.system.tenantMembership.findUnique({
      where: { tenantId_userId: { tenantId: row.tenantId, userId: row.userId } },
      select: {
        status: true,
        user: true,
        tenant: { select: { name: true, status: true, deletedAt: true } },
      },
    });
    if (
      !membership ||
      membership.status !== 'INVITED' ||
      membership.tenant.status !== 'ACTIVE' ||
      membership.tenant.deletedAt ||
      membership.user.status === 'DISABLED' ||
      membership.user.deletedAt
    ) {
      throw invalid;
    }
    return { user: membership.user, tenantId: row.tenantId, tenantName: membership.tenant.name };
  }

  private async sendInvitation(user: User, tenantId: string, tenantName: string): Promise<void> {
    const principal = RequestContext.requirePrincipal();
    const token = await this.tokens.issue({
      userId: user.id,
      purpose: 'INVITATION',
      tenantId,
      createdById: principal.userId,
    });
    await this.mail.sendInvitation(user.email, token, {
      tenantName,
      inviterName: principal.fullName,
    });
  }
}
