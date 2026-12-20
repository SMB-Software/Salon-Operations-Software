import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PLATFORM_ROLE_PERMISSIONS } from '@salon/shared';
import type { Request } from 'express';
import { RequestContext, type TenantRegion } from '../../../common/context/request-context.js';
import { ReasonedException } from '../../../common/errors/reasoned.exception.js';
import { PrincipalAccessService } from '../../access-control/principal-access.service.js';
import { AccessTokenService } from '../access-token.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { SessionsService } from '../sessions/sessions.service.js';

const BEARER = /^Bearer ([A-Za-z0-9._-]+)$/;

/**
 * Global authentication (deny by default). Every route needs a valid access
 * token unless it is `@Public()`. Beyond the signature and expiry, the guard
 * checks that the session is not revoked, the account is active and, when
 * the token names a tenant, that the membership and tenant are still active.
 * The resolved principal goes into RequestContext for guards, services and RLS.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly sessions: SessionsService,
    private readonly access: PrincipalAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const header = context.switchToHttp().getRequest<Request>().header('authorization');
    const token = header?.match(BEARER)?.[1];
    if (!token) throw new UnauthorizedException('Authentication required');

    const claims = await this.tokens.verify(token);
    const session = await this.sessions.resolve(claims.sessionId);
    if (!session || session.userId !== claims.userId) {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }

    let tenantPermissions: ReadonlySet<string> = new Set();
    let branchAccess: 'ALL' | readonly string[] = [];
    let tenantRegion: TenantRegion | null = null;
    if (claims.tenantId) {
      const access = await this.access.load(claims.tenantId, claims.userId);
      if (!access) {
        // Suspended, removed, or the business was suspended. A refresh issues a
        // token without this tenant, and the UI asks the user to pick again.
        throw new ReasonedException(
          HttpStatus.UNAUTHORIZED,
          'Your access to this business has ended',
          'TENANT_ACCESS_ENDED',
        );
      }
      tenantPermissions = access.permissions;
      branchAccess = access.branchAccess;
      tenantRegion = access.region;
    }

    const platformPermissions = session.platformRole
      ? PLATFORM_ROLE_PERMISSIONS[session.platformRole]
      : [];
    RequestContext.setPrincipal({
      userId: claims.userId,
      sessionId: session.id,
      tenantId: claims.tenantId,
      platformRole: session.platformRole,
      branchAccess,
      permissions: new Set([...tenantPermissions, ...platformPermissions]),
      fullName: session.fullName,
      email: session.email,
      tenantRegion,
    });
    return true;
  }
}
