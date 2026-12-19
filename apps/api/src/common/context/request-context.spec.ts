import { ForbiddenException } from '@nestjs/common';
import { RequestContext } from './request-context.js';

const principal = (tenantId: string | null) => ({
  userId: 'u1',
  tenantId,
  branchAccess: 'ALL' as const,
  permissions: new Set<string>(),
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
});
