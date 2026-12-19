import { SetMetadata } from '@nestjs/common';

export const AUTHENTICATED_ONLY_KEY = 'auth:authenticatedOnly';

/**
 * Marks a route that any signed-in user may call, with or without an active
 * business, and without a specific permission (e.g. `GET /auth/me`, creating
 * a business). PermissionsGuard denies routes that carry neither this,
 * `@RequirePermissions()` nor `@Public()`, so forgetting an annotation fails
 * closed.
 */
export const Authenticated = (): MethodDecorator & ClassDecorator =>
  SetMetadata(AUTHENTICATED_ONLY_KEY, true);
