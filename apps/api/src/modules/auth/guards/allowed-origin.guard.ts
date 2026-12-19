import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppConfigService } from '../../../config/app-config.service.js';

/**
 * CSRF defence for the cookie-authenticated endpoints (refresh, sign-out and
 * the ones that set the cookie), on top of SameSite=Strict: a browser request
 * must come from an allowed origin. Requests without an Origin header (not
 * from a browser page) carry no ambient cookie risk and pass.
 */
@Injectable()
export class AllowedOriginGuard implements CanActivate {
  constructor(private readonly config: AppConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const origin = context.switchToHttp().getRequest<Request>().header('origin');
    if (origin === undefined || this.config.get('CORS_ORIGINS').includes(origin)) return true;
    throw new ForbiddenException('Request origin not allowed');
  }
}
