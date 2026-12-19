import { Injectable, Logger } from '@nestjs/common';
import type { PlatformRoleKey } from '@salon/shared';
import { TtlCache } from '../../../common/cache/ttl-cache.js';
import { RequestContext } from '../../../common/context/request-context.js';
import { TOKEN_PATTERN, generateToken, sha256Hex } from '../../../common/crypto/tokens.js';
import { AppConfigService } from '../../../config/app-config.service.js';
import { SystemPrismaService } from '../../../database/system-prisma.service.js';
import type { AuthSession, User } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';

const DAY_MS = 24 * 60 * 60_000;

export type RevokeReason =
  | 'SIGN_OUT'
  | 'SIGN_OUT_ALL'
  | 'TOKEN_REUSE'
  | 'PASSWORD_RESET'
  | 'PASSWORD_CHANGED'
  | 'USER_DISABLED';

/** What the auth guard needs about a session on every request. */
export interface ActiveSession {
  id: string;
  userId: string;
  platformRole: PlatformRoleKey | null;
  fullName: string;
  email: string;
}

type SessionWithUser = AuthSession & { user: User };

export interface RotationResult {
  session: AuthSession;
  /** The new refresh token, or null inside the grace window (no new cookie). */
  refreshToken: string | null;
}

/**
 * Auth sessions and refresh-token rotation (docs/08):
 *
 *  - each refresh replaces the session's token and remembers the previous hash;
 *  - presenting the previous token within REFRESH_REUSE_GRACE_SECONDS (two
 *    tabs refreshing at once) yields an access token without rotating again;
 *  - presenting it later means two parties hold the token: the session is
 *    revoked (reuse detection);
 *  - sliding expiry of REFRESH_TOKEN_TTL_DAYS, capped by an absolute lifetime.
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);
  private readonly cache: TtlCache<ActiveSession | null>;

  constructor(
    private readonly system: SystemPrismaService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {
    this.cache = new TtlCache(config.get('AUTH_CACHE_TTL_MS'));
  }

  /** Sliding lifetime of the refresh cookie. */
  get refreshTtlMs(): number {
    return this.config.get('REFRESH_TOKEN_TTL_DAYS') * DAY_MS;
  }

  async create(
    userId: string,
    activeTenantId: string | null,
  ): Promise<{ session: AuthSession; refreshToken: string }> {
    const refreshToken = generateToken();
    const now = Date.now();
    const absoluteExpiresAt = new Date(
      now + this.config.get('REFRESH_TOKEN_ABSOLUTE_TTL_DAYS') * DAY_MS,
    );
    const context = RequestContext.current();
    const session = await this.system.authSession.create({
      data: {
        userId,
        activeTenantId,
        refreshTokenHash: sha256Hex(refreshToken),
        expiresAt: new Date(Math.min(now + this.refreshTtlMs, absoluteExpiresAt.getTime())),
        absoluteExpiresAt,
        ipAddress: context?.ip?.slice(0, 45) ?? null,
        userAgent: context?.userAgent ?? null,
      },
    });
    return { session, refreshToken };
  }

  /** Rotates a refresh token. Null when it is unknown, expired, revoked or reused. */
  async rotate(refreshToken: string): Promise<RotationResult | null> {
    if (!TOKEN_PATTERN.test(refreshToken)) return null;
    const hash = sha256Hex(refreshToken);
    const now = new Date();

    const current = await this.system.authSession.findUnique({
      where: { refreshTokenHash: hash },
      include: { user: true },
    });
    if (current) {
      if (!isUsable(current, now)) return null;
      const next = generateToken();
      const expiresAt = new Date(
        Math.min(now.getTime() + this.refreshTtlMs, current.absoluteExpiresAt.getTime()),
      );
      const context = RequestContext.current();
      // Compare-and-swap on the token hash: of two parallel refreshes, one rotates.
      const { count } = await this.system.authSession.updateMany({
        where: { id: current.id, refreshTokenHash: hash, revokedAt: null },
        data: {
          refreshTokenHash: sha256Hex(next),
          previousTokenHash: hash,
          rotatedAt: now,
          expiresAt,
          lastUsedAt: now,
          ipAddress: context?.ip?.slice(0, 45) ?? current.ipAddress,
          userAgent: context?.userAgent ?? current.userAgent,
        },
      });
      if (count === 1) {
        return { session: { ...current, expiresAt, rotatedAt: now }, refreshToken: next };
      }
      // Lost the race: the token is now the session's previous one. Fall through.
    }

    const rotated = await this.system.authSession.findUnique({
      where: { previousTokenHash: hash },
      include: { user: true },
    });
    if (!rotated || rotated.revokedAt) return null;

    const graceMs = this.config.get('REFRESH_REUSE_GRACE_SECONDS') * 1000;
    if (
      rotated.rotatedAt &&
      now.getTime() - rotated.rotatedAt.getTime() <= graceMs &&
      isUsable(rotated, now)
    ) {
      return { session: rotated, refreshToken: null };
    }

    // A rotated token came back after the grace window: someone else has it.
    this.logger.warn(`Refresh token reuse detected; session ${rotated.id} revoked`);
    await this.revoke(rotated.id, 'TOKEN_REUSE');
    await this.audit.record(this.system, {
      action: 'session.token-reuse-detected',
      entityType: 'session',
      entityId: rotated.id,
      tenantId: null,
      actor: null,
      metadata: { userId: rotated.userId },
    });
    return null;
  }

  /** The live session behind an access token's `sid` (cached briefly), or null. */
  resolve(sessionId: string): Promise<ActiveSession | null> {
    return this.cache.getOrLoad(sessionId, async () => {
      const session = await this.system.authSession.findUnique({
        where: { id: sessionId },
        include: { user: true },
      });
      const now = new Date();
      if (!session || session.revokedAt || session.absoluteExpiresAt <= now) return null;
      if (session.user.status !== 'ACTIVE' || session.user.deletedAt) return null;
      return {
        id: session.id,
        userId: session.userId,
        platformRole: session.user.platformRole,
        fullName: session.user.fullName,
        email: session.user.email,
      };
    });
  }

  /** The session a refresh token (current or just-rotated) belongs to, for sign-out. */
  findByRefreshToken(refreshToken: string): Promise<AuthSession | null> {
    if (!TOKEN_PATTERN.test(refreshToken)) return Promise.resolve(null);
    const hash = sha256Hex(refreshToken);
    return this.system.authSession.findFirst({
      where: { OR: [{ refreshTokenHash: hash }, { previousTokenHash: hash }] },
    });
  }

  async setActiveTenant(sessionId: string, tenantId: string | null): Promise<void> {
    await this.system.authSession.update({
      where: { id: sessionId },
      data: { activeTenantId: tenantId, lastUsedAt: new Date() },
    });
  }

  /** The business the user last worked in, to pre-select it at the next sign-in. */
  async lastActiveTenantId(userId: string): Promise<string | null> {
    const session = await this.system.authSession.findFirst({
      where: { userId, activeTenantId: { not: null } },
      orderBy: { lastUsedAt: 'desc' },
      select: { activeTenantId: true },
    });
    return session?.activeTenantId ?? null;
  }

  async revoke(sessionId: string, reason: RevokeReason): Promise<void> {
    await this.system.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    this.cache.delete(sessionId);
  }

  /** Revokes every session of the user, optionally keeping the current one. */
  async revokeAllForUser(
    userId: string,
    reason: RevokeReason,
    exceptSessionId?: string,
  ): Promise<void> {
    await this.system.authSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    // Sessions are cached by id; drop them all rather than track ids per user.
    this.cache.clear();
  }
}

function isUsable(session: SessionWithUser, now: Date): boolean {
  return (
    !session.revokedAt &&
    session.expiresAt > now &&
    session.absoluteExpiresAt > now &&
    session.user.status === 'ACTIVE' &&
    !session.user.deletedAt
  );
}
