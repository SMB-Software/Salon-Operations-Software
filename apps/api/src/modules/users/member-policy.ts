import { ForbiddenException } from '@nestjs/common';
import type { RequestPrincipal } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import type { ResolvedRole } from '../access-control/role-assignments.service.js';

/**
 * Who may manage whom (pure rules, unit-tested):
 *  - nobody changes their own access (no accidental self-lockout, no self-promotion);
 *  - you may only manage members whose permissions you all hold yourself;
 *  - members limited to some branches may only manage, and grant, those branches.
 */
export const MemberPolicy = {
  assertNotSelf(principal: RequestPrincipal, userId: string): void {
    if (principal.userId === userId) {
      throw businessRule(
        'SELF_CHANGE',
        "You can't change your own access. Ask another administrator.",
      );
    }
  },

  assertCanManage(
    principal: RequestPrincipal,
    target: { roles: ResolvedRole[]; allBranches: boolean; branchIds: readonly string[] },
  ): void {
    const missing = target.roles
      .flatMap((r) => r.permissions)
      .some((key) => !principal.permissions.has(key));
    if (missing) {
      throw new ForbiddenException(
        "You can't manage a member who has permissions that you don't have",
      );
    }
    MemberPolicy.assertBranchesWithin(principal, target.allBranches, target.branchIds);
  },

  /** Branch access that `principal` may grant (or manage). */
  assertBranchesWithin(
    principal: RequestPrincipal,
    allBranches: boolean,
    branchIds: readonly string[],
  ): void {
    const own = principal.branchAccess;
    if (own === 'ALL') return;
    if (allBranches || branchIds.some((id) => !own.includes(id))) {
      throw new ForbiddenException('You can only grant access to your own branches');
    }
  },
};
