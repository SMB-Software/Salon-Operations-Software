import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PLATFORM_ROLES, type PlatformRoleKey } from '@salon/shared';
import { SignJWT, jwtVerify } from 'jose';
import { AppConfigService } from '../../config/app-config.service.js';

const ISSUER = 'salon-api';
const AUDIENCE = 'salon-app';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AccessClaims {
  /** User id (`sub`). */
  userId: string;
  /** Auth session id (`sid`). */
  sessionId: string;
  /** Active tenant (`tid`), absent until one is chosen. */
  tenantId: string | null;
  /** Platform role (`prl`), informational; the guard reads the current one from the database. */
  platformRole: PlatformRoleKey | null;
}

/**
 * Short-lived access tokens: HS256 JWTs (docs/08). Permissions are not
 * embedded; the guard resolves them per request so role changes apply within
 * seconds instead of at token expiry.
 */
@Injectable()
export class AccessTokenService {
  private readonly key: Uint8Array;
  readonly ttlSeconds: number;

  constructor(config: AppConfigService) {
    this.key = new TextEncoder().encode(config.get('JWT_ACCESS_SECRET'));
    this.ttlSeconds = config.get('JWT_ACCESS_TTL_SECONDS');
  }

  sign(claims: AccessClaims): Promise<string> {
    return new SignJWT({
      sid: claims.sessionId,
      ...(claims.tenantId ? { tid: claims.tenantId } : {}),
      ...(claims.platformRole ? { prl: claims.platformRole } : {}),
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.ttlSeconds}s`)
      .sign(this.key);
  }

  /** Verified claims, or 401. Only HS256 is accepted (no `alg: none`, no key confusion). */
  async verify(token: string): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: AUDIENCE,
        requiredClaims: ['sub', 'sid', 'exp', 'iat'],
      });
      const { sub, sid, tid, prl } = payload as Record<string, unknown>;
      if (
        typeof sub !== 'string' ||
        !UUID.test(sub) ||
        typeof sid !== 'string' ||
        !UUID.test(sid) ||
        (tid !== undefined && (typeof tid !== 'string' || !UUID.test(tid))) ||
        (prl !== undefined && !(PLATFORM_ROLES as readonly unknown[]).includes(prl))
      ) {
        throw new Error('malformed claims');
      }
      return {
        userId: sub,
        sessionId: sid,
        tenantId: (tid as string | undefined) ?? null,
        platformRole: (prl as PlatformRoleKey | undefined) ?? null,
      };
    } catch {
      throw new UnauthorizedException('Your session has expired. Please sign in again.');
    }
  }
}
