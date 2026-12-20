import { type ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RequestContext, type RequestPrincipal } from '../../../common/context/request-context.js';
import { Authenticated } from '../decorators/authenticated.decorator.js';
import { Public } from '../decorators/public.decorator.js';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../decorators/require-permissions.decorator.js';
import { PermissionsGuard } from './permissions.guard.js';

class Routes {
  @Public() open() {}
  @Authenticated() signedIn() {}
  @RequirePermissions('branches.view', 'branches.manage') manage() {}
  @RequirePermissions('platform.tenants.view') platform() {}
  @RequireAnyPermission('appointments.view', 'appointments.view-own') calendar() {}
  forgotten() {}
}

const guard = new PermissionsGuard(new Reflector());
const contextFor = (handler: keyof Routes) =>
  ({
    getType: () => 'http',
    getHandler: () => Routes.prototype[handler],
    getClass: () => Routes,
  }) as unknown as ExecutionContext;

const principal = (permissions: string[], tenantId: string | null = 't1'): RequestPrincipal => ({
  userId: 'u',
  sessionId: 's',
  tenantId,
  platformRole: null,
  branchAccess: 'ALL',
  permissions: new Set(permissions),
  fullName: 'U',
  email: 'u@example.com',
});

const check = (handler: keyof Routes, who?: RequestPrincipal) =>
  RequestContext.run({ requestId: 'r' }, () => {
    if (who) RequestContext.setPrincipal(who);
    return guard.canActivate(contextFor(handler));
  });

describe('PermissionsGuard', () => {
  it('lets public routes through without a principal', () => {
    expect(check('open')).toBe(true);
  });

  it('allows @Authenticated routes for any signed-in user', () => {
    expect(check('signedIn', principal([], null))).toBe(true);
    expect(() => check('signedIn')).toThrow(UnauthorizedException);
  });

  it('requires every listed permission', () => {
    expect(check('manage', principal(['branches.view', 'branches.manage']))).toBe(true);
    expect(() => check('manage', principal(['branches.view']))).toThrow(ForbiddenException);
  });

  it('asks for a business when a tenant permission is needed without one', () => {
    expect(() => check('manage', principal([], null))).toThrow(/Choose a business/);
  });

  it('checks platform permissions without a tenant', () => {
    expect(check('platform', principal(['platform.tenants.view'], null))).toBe(true);
    expect(() => check('platform', principal([], null))).toThrow(/permission/);
  });

  it('denies routes that declare no access rule (fail closed)', () => {
    expect(() => check('forgotten', principal(['branches.view']))).toThrow(ForbiddenException);
  });

  it('accepts any one of the alternatives of @RequireAnyPermission', () => {
    expect(check('calendar', principal(['appointments.view-own']))).toBe(true);
    expect(check('calendar', principal(['appointments.view']))).toBe(true);
    expect(() => check('calendar', principal(['customers.view']))).toThrow(ForbiddenException);
    expect(() => check('calendar', principal([], null))).toThrow(/Choose a business/);
  });
});
