import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { BranchesModule } from '../branches/branches.module.js';
import { UsersModule } from '../users/users.module.js';
import { AccessTokenService } from './access-token.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AllowedOriginGuard } from './guards/allowed-origin.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { PermissionsGuard } from './guards/permissions.guard.js';
import { SessionsService } from './sessions/sessions.service.js';

/**
 * Authentication & authorization (NestJS-owned; ADR-003). Owns auth_sessions.
 *
 * Registers the global guards, in this order:
 *   JwtAuthGuard      deny unless @Public(); fills RequestContext.principal
 *   PermissionsGuard  enforce @RequirePermissions / @Authenticated (deny if neither)
 * (ThrottlerGuard, registered in AppModule, runs before both.)
 */
@Module({
  imports: [UsersModule, AccessControlModule, BranchesModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionsService,
    AccessTokenService,
    AllowedOriginGuard,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [AuthService, SessionsService],
})
export class AuthModule {}
