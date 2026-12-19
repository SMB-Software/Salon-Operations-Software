import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'auth:isPublic';

/**
 * Marks a route as reachable without authentication. The global JwtAuthGuard
 * denies every route that does not carry this marker, so new endpoints are
 * private by default. Every use is a reviewed exception.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
