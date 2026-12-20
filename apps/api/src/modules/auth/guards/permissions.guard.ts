import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RequestContext } from '../../../common/context/request-context.js';
import { AUTHENTICATED_ONLY_KEY } from '../decorators/authenticated.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import {
  ANY_PERMISSION_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../decorators/require-permissions.decorator.js';

/**
 * Global authorization, after JwtAuthGuard. A route must declare its access:
 *  - `@Public()`               anyone;
 *  - `@Authenticated()`        any signed-in user;
 *  - `@RequirePermissions(…)`  all listed permissions in the active tenant
 *                              (or the platform role for `platform.*`);
 *  - `@RequireAnyPermission(…)` at least one of the listed permissions.
 * A route with none of them is denied (and logged): a forgotten annotation
 * fails closed instead of exposing the endpoint.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const required = this.reflector.getAllAndOverride<string[] | undefined>(
      REQUIRED_PERMISSIONS_KEY,
      targets,
    );
    const principal = RequestContext.requirePrincipal();

    const anyOf = this.reflector.getAllAndOverride<string[] | undefined>(
      ANY_PERMISSION_KEY,
      targets,
    );
    if (anyOf) {
      if (anyOf.some((key) => principal.permissions.has(key))) return true;
      throw new ForbiddenException(
        principal.tenantId ? 'You do not have permission to do this' : 'Choose a business first',
      );
    }

    if (!required) {
      if (this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY_KEY, targets)) return true;
      this.logger.error(
        `${context.getClass().name}.${context.getHandler().name} declares no access rule; denied`,
      );
      throw new ForbiddenException('Access denied');
    }

    const missing = required.filter((key) => !principal.permissions.has(key));
    if (missing.length) {
      throw new ForbiddenException(
        principal.tenantId || required.every((k) => k.startsWith('platform.'))
          ? 'You do not have permission to do this'
          : 'Choose a business first',
      );
    }
    return true;
  }
}
