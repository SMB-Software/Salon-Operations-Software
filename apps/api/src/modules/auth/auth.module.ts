import { Module } from '@nestjs/common';

/**
 * Authentication & authorization (NestJS-owned; ADR-003).
 *
 * Phase 0 provides only the route metadata contract — `@Public()` and
 * `@RequirePermissions()` — so endpoints written now are annotated correctly.
 * Nothing is enforced yet: there are no protected endpoints in Phase 0.
 *
 * Phase 1 adds here (docs/08-authentication-authorization.md):
 *  - sign-in, refresh-token rotation, sign-out, password reset, email verification
 *  - the global JwtAuthGuard (deny unless @Public) that fills RequestContext.principal
 *  - the global PermissionsGuard that enforces @RequirePermissions and branch access
 */
@Module({})
export class AuthModule {}
