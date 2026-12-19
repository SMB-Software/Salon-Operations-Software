import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { RequestContext, type RequestPrincipal } from './request-context.js';

const principal = (
  tenantId: string | null,
  branchAccess: RequestPrincipal['branchAccess'] = 'ALL',
): RequestPrincipal => ({
  userId: 'u1',
  sessionId: 's1',
  tenantId,
  platformRole: null,
  branchAccess,
  permissions: new Set<string>(),
  fullName: 'Test User',
  email: 'test@example.com',
});

describe('RequestContext', () => {
  it('isolates context between concurrent requests', async () => {
    const seen = await Promise.all(
      ['t-a', 't-b'].map((tenantId) =>
        RequestContext.run({ requestId: tenantId }, async () => {
          RequestContext.setPrincipal(principal(tenantId));
          await new Promise((r) => setTimeout(r, 5));
          return RequestContext.requireTenantId();
        }),
      ),
    );
    expect(seen).toEqual(['t-a', 't-b']);
  });

  it('fails closed when there is no tenant', () => {
    expect(() => RequestContext.requireTenantId()).toThrow(ForbiddenException);
    RequestContext.run({ requestId: 'r' }, () => {
      RequestContext.setPrincipal(principal(null));
      expect(() => RequestContext.requireTenantId()).toThrow(ForbiddenException);
    });
  });

  it('requires a principal', () => {
    RequestContext.run({ requestId: 'r' }, () => {
      expect(() => RequestContext.requirePrincipal()).toThrow(UnauthorizedException);
    });
  });

  it('enforces branch access lists', () => {
    RequestContext.run({ requestId: 'r' }, () => {
      RequestContext.setPrincipal(principal('t', ['b1']));
      expect(RequestContext.canAccessBranch('b1')).toBe(true);
      expect(RequestContext.canAccessBranch('b2')).toBe(false);
      expect(() => RequestContext.assertBranchAccess('b2')).toThrow(ForbiddenException);
      expect(RequestContext.branchFilter()).toEqual(['b1']);
    });
    RequestContext.run({ requestId: 'r' }, () => {
      RequestContext.setPrincipal(principal('t', 'ALL'));
      expect(RequestContext.canAccessBranch('anything')).toBe(true);
      expect(RequestContext.branchFilter()).toBeNull();
    });
  });

  it('denies branch access without a principal', () => {
    RequestContext.run({ requestId: 'r' }, () => {
      expect(RequestContext.canAccessBranch('b1')).toBe(false);
    });
  });
});
