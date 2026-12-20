import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '@salon/shared';

export const REQUIRED_PERMISSIONS_KEY = 'auth:requiredPermissions';

/**
 * Declares the permissions a route needs (all of them), enforced by the
 * global PermissionsGuard against the caller's roles in the active tenant
 * (or platform role for `platform.*` keys). Keys are type-checked against the
 * shared permission catalog.
 */
export const RequirePermissions = (
  ...permissions: [PermissionKey, ...PermissionKey[]]
): MethodDecorator & ClassDecorator => SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export const ANY_PERMISSION_KEY = 'auth:anyPermission';

/**
 * Like `@RequirePermissions()`, but one of the listed permissions is enough.
 * For routes whose service narrows the result by which one the caller holds
 * (e.g. `appointments.view` sees everything, `appointments.view-own` only the
 * caller's own appointments).
 */
export const RequireAnyPermission = (
  ...permissions: [PermissionKey, PermissionKey, ...PermissionKey[]]
): MethodDecorator & ClassDecorator => SetMetadata(ANY_PERMISSION_KEY, permissions);
