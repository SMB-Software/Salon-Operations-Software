import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PLATFORM_ROLE_PERMISSIONS, type MeResponse } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { User } from '../../generated/prisma/client.js';
import { PrincipalAccessService } from '../access-control/principal-access.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { IdentityService } from '../users/identity/identity.service.js';
import { PasswordService } from '../users/identity/password.service.js';
import { AccessTokenService } from './access-token.service.js';
import type { AuthTokenResponseDto, UpdateProfileDto } from './dto/auth.dto.js';
import { SessionsService } from './sessions/sessions.service.js';

const INVALID_CREDENTIALS = 'Invalid email or password';

/** An access token response plus, when the session's refresh token changed, the new one. */
export interface IssuedTokens {
  body: AuthTokenResponseDto;
  /** Set the refresh cookie to this, if present. */
  refreshToken: string | null;
}

/**
 * Sign-in, refresh, tenant switching and the `me` view (docs/08).
 *
 * Sign-in failures are indistinguishable from the outside: same message,
 * same status, same argon2 work whether the account is unknown, locked,
 * disabled or the password is wrong.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly identity: IdentityService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly tokens: AccessTokenService,
    private readonly access: PrincipalAccessService,
    private readonly branches: BranchesService,
    private readonly prisma: PrismaService,
  ) {}

  async signIn(email: string, password: string): Promise<IssuedTokens> {
    const user = await this.identity.findByEmail(email);
    if (!user || !this.identity.canSignIn(user)) {
      await this.passwords.verify(null, password);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!(await this.passwords.verify(user.passwordHash, password))) {
      await this.identity.recordFailedSignIn(user);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    await this.identity.recordSuccessfulSignIn(user.id);
    return this.startSession(user.id, await this.defaultTenant(user.id));
  }

  /** Creates a session (e.g. after sign-up or accepting an invitation) and issues tokens. */
  async startSession(userId: string, tenantId: string | null): Promise<IssuedTokens> {
    const { session, refreshToken } = await this.sessions.create(userId, tenantId);
    return {
      body: await this.issue(userId, session.id, tenantId),
      refreshToken,
    };
  }

  async refresh(refreshToken: string | undefined): Promise<IssuedTokens> {
    const rotated = refreshToken ? await this.sessions.rotate(refreshToken) : null;
    if (!rotated) {
      throw new UnauthorizedException('Your session has ended. Please sign in again.');
    }
    const { session } = rotated;
    let tenantId = session.activeTenantId;
    if (tenantId && !(await this.access.load(tenantId, session.userId))) {
      // Membership or business no longer active: continue without a business.
      tenantId = null;
      await this.sessions.setActiveTenant(session.id, null);
    }
    return {
      body: await this.issue(session.userId, session.id, tenantId),
      refreshToken: rotated.refreshToken,
    };
  }

  async switchTenant(tenantId: string): Promise<AuthTokenResponseDto> {
    const principal = RequestContext.requirePrincipal();
    if (!(await this.access.load(tenantId, principal.userId))) {
      throw new ForbiddenException('You are not an active member of this business');
    }
    await this.sessions.setActiveTenant(principal.sessionId, tenantId);
    return this.issue(principal.userId, principal.sessionId, tenantId);
  }

  async signOut(refreshToken: string | undefined, everywhere: boolean): Promise<void> {
    const session = refreshToken ? await this.sessions.findByRefreshToken(refreshToken) : null;
    if (!session) return;
    if (everywhere) await this.sessions.revokeAllForUser(session.userId, 'SIGN_OUT_ALL');
    else await this.sessions.revoke(session.id, 'SIGN_OUT');
  }

  me(): Promise<MeResponse> {
    const principal = RequestContext.requirePrincipal();
    return this.buildMe(principal.userId, principal.tenantId);
  }

  async updateProfile(dto: UpdateProfileDto): Promise<MeResponse> {
    const principal = RequestContext.requirePrincipal();
    await this.identity.updateProfile(principal.userId, dto);
    return this.buildMe(principal.userId, principal.tenantId);
  }

  private async issue(
    userId: string,
    sessionId: string,
    tenantId: string | null,
  ): Promise<AuthTokenResponseDto> {
    const me = await this.buildMe(userId, tenantId);
    const accessToken = await this.tokens.sign({
      userId,
      sessionId,
      tenantId: me.activeTenant?.id ?? null,
      platformRole: me.user.platformRole,
    });
    return { accessToken, expiresIn: this.tokens.ttlSeconds, me };
  }

  private async buildMe(userId: string, tenantId: string | null): Promise<MeResponse> {
    const user = await this.identity.findById(userId);
    if (!user) throw new UnauthorizedException('Your session has ended. Please sign in again.');
    const [tenants, activeTenant, access] = await Promise.all([
      this.identity.tenantOptions(userId),
      tenantId ? this.identity.activeTenant(tenantId) : Promise.resolve(null),
      tenantId ? this.access.load(tenantId, userId) : Promise.resolve(null),
    ]);
    const active = activeTenant && access ? activeTenant : null;
    const branches =
      active && access
        ? await this.prisma.withTenant(active.id, (tx) =>
            this.branches.options(tx, active.id, access.branchAccess),
          )
        : [];
    const platformPermissions = user.platformRole
      ? PLATFORM_ROLE_PERMISSIONS[user.platformRole]
      : [];
    return {
      user: toSessionUser(user),
      tenants,
      activeTenant: active,
      permissions: [...(access && active ? access.permissions : []), ...platformPermissions],
      branchAccess:
        access && active ? (access.branchAccess === 'ALL' ? 'ALL' : [...access.branchAccess]) : [],
      branches,
    };
  }

  /** One business: that one. Several: the last one used, if still available. */
  private async defaultTenant(userId: string): Promise<string | null> {
    const options = await this.identity.tenantOptions(userId);
    if (options.length === 1) return options[0]!.id;
    if (options.length === 0) return null;
    const last = await this.sessions.lastActiveTenantId(userId);
    return options.some((t) => t.id === last) ? last : null;
  }
}

function toSessionUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    preferredLocale: user.preferredLocale,
    emailVerified: user.emailVerifiedAt !== null,
    platformRole: user.platformRole,
  };
}
