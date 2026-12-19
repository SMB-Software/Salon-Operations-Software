import { ForbiddenException } from '@nestjs/common';
import type { RequestPrincipal } from '../../common/context/request-context.js';
import type { ResolvedRole } from '../access-control/role-assignments.service.js';
import { MemberPolicy } from './member-policy.js';

const principal = (
  permissions: string[],
  branchAccess: RequestPrincipal['branchAccess'] = 'ALL',
): RequestPrincipal => ({
  userId: 'actor',
  sessionId: 's',
  tenantId: 't',
  platformRole: null,
  branchAccess,
  permissions: new Set(permissions),
  fullName: 'Actor',
  email: 'actor@example.com',
});

const role = (permissions: string[]): ResolvedRole => ({
  id: 'r',
  key: 'k',
  name: 'n',
  isOwner: false,
  permissions,
});

describe('MemberPolicy', () => {
  it('forbids changing your own access', () => {
    expect(() => MemberPolicy.assertNotSelf(principal([]), 'actor')).toThrow(/your own access/);
    expect(() => MemberPolicy.assertNotSelf(principal([]), 'someone')).not.toThrow();
  });

  it('lets you manage members whose permissions you hold', () => {
    const admin = principal(['users.view', 'users.manage', 'branches.view']);
    expect(() =>
      MemberPolicy.assertCanManage(admin, {
        roles: [role(['branches.view'])],
        allBranches: true,
        branchIds: [],
      }),
    ).not.toThrow();
  });

  it('forbids managing someone more privileged (e.g. an admin managing the owner)', () => {
    const admin = principal(['users.manage']);
    expect(() =>
      MemberPolicy.assertCanManage(admin, {
        roles: [role(['users.manage', 'roles.manage'])],
        allBranches: true,
        branchIds: [],
      }),
    ).toThrow(ForbiddenException);
  });

  it('keeps branch-limited managers inside their branches', () => {
    const manager = principal(['users.manage'], ['b1']);
    expect(() => MemberPolicy.assertBranchesWithin(manager, false, ['b1'])).not.toThrow();
    expect(() => MemberPolicy.assertBranchesWithin(manager, false, ['b2'])).toThrow(
      /your own branches/,
    );
    expect(() => MemberPolicy.assertBranchesWithin(manager, true, [])).toThrow(/your own branches/);
  });
});
