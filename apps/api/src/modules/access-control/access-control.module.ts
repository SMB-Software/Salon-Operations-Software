import { Module } from '@nestjs/common';
import { PrincipalAccessService } from './principal-access.service.js';
import { RoleAssignmentsService } from './role-assignments.service.js';
import { RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';

/**
 * Roles, permissions and role assignments (roles, role_permissions,
 * user_roles; the permissions catalog is read-only). Depends only on audit.
 */
@Module({
  controllers: [RolesController],
  providers: [RolesService, RoleAssignmentsService, PrincipalAccessService],
  exports: [RolesService, RoleAssignmentsService, PrincipalAccessService],
})
export class AccessControlModule {}
