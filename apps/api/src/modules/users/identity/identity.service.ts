import { Injectable } from '@nestjs/common';
import type { ActiveTenant, TenantOption } from '@salon/shared';
import { AppConfigService } from '../../../config/app-config.service.js';
import { SystemPrismaService } from '../../../database/system-prisma.service.js';
import { Prisma, type User } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';

/** Longest lockout, however many failures (docs/13: progressive delay). */
const MAX_LOCK_MINUTES = 15;

export const normaliseEmail = (email: string): string => email.trim().toLowerCase();

/**
 * Lockout after `failures` consecutive failed sign-ins: none below the
 * threshold, then 1, 2, 4, 8 minutes, capped at 15.
 */
export function lockoutMinutes(failures: number, threshold: number): number {
  if (failures < threshold) return 0;
  return Math.min(2 ** (failures - threshold), MAX_LOCK_MINUTES);
}

/**
 * Global user identities (the `users` table). Users exist before and across
 * tenants, so this runs on the system connection. Sign-in, sign-up and
 * invitations go through here; tenant-scoped member views use the members
 * service under RLS.
 */
@Injectable()
export class IdentityService {
  constructor(
    private readonly system: SystemPrismaService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.system.user.findUnique({ where: { email: normaliseEmail(email) } });
  }

  findById(id: string): Promise<User | null> {
    return this.system.user.findUnique({ where: { id } });
  }

  /** Whether the user may sign in at all (status, deletion, lockout). */
  canSignIn(user: User, now = new Date()): boolean {
    return (
      user.status === 'ACTIVE' &&
      !user.deletedAt &&
      user.passwordHash !== null &&
      !(user.lockedUntil && user.lockedUntil > now)
    );
  }

  async recordFailedSignIn(user: User): Promise<void> {
    const failures = user.failedSignInCount + 1;
    const minutes = lockoutMinutes(failures, this.config.get('AUTH_LOCKOUT_THRESHOLD'));
    await this.system.user.update({
      where: { id: user.id },
      data: {
        failedSignInCount: failures,
        lockedUntil: minutes ? new Date(Date.now() + minutes * 60_000) : null,
      },
    });
    if (minutes) {
      await this.audit.record(this.system, {
        action: 'user.sign-in-locked',
        entityType: 'user',
        entityId: user.id,
        tenantId: null,
        actor: null,
        metadata: { failures, lockedMinutes: minutes },
      });
    }
  }

  async recordSuccessfulSignIn(userId: string): Promise<void> {
    await this.system.user.update({
      where: { id: userId },
      data: { failedSignInCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
  }

  /** Businesses the user can switch to: active memberships in active tenants. */
  async tenantOptions(userId: string): Promise<TenantOption[]> {
    const memberships = await this.system.tenantMembership.findMany({
      where: { userId, status: 'ACTIVE', tenant: { status: 'ACTIVE', deletedAt: null } },
      select: {
        tenant: { select: { id: true, name: true, slug: true } },
        roles: { select: { role: { select: { name: true } } } },
      },
      orderBy: { tenant: { name: 'asc' } },
    });
    return memberships.map((m) => ({
      id: m.tenant.id,
      name: m.tenant.name,
      slug: m.tenant.slug,
      roles: m.roles.map((r) => r.role.name),
    }));
  }

  async activeTenant(tenantId: string): Promise<ActiveTenant | null> {
    const tenant = await this.system.tenant.findFirst({
      where: { id: tenantId, status: 'ACTIVE', deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        countryCode: true,
        currencyCode: true,
        timezone: true,
        defaultLocale: true,
      },
    });
    return tenant;
  }

  /** Businesses in which the user holds the owner role (for the per-user limit). */
  countOwnedTenants(userId: string): Promise<number> {
    return this.system.tenantMembership.count({
      where: {
        userId,
        tenant: { deletedAt: null },
        roles: { some: { role: { key: 'business-owner', isSystem: true } } },
      },
    });
  }

  /**
   * The user for an email address, created as INVITED (no password) when it
   * doesn't exist. Used by invitations and sign-up; neither reveals which case
   * happened.
   */
  async findOrCreatePending(email: string, fullName: string): Promise<User> {
    const normalised = normaliseEmail(email);
    const existing = await this.system.user.findUnique({ where: { email: normalised } });
    if (existing) return existing;
    try {
      return await this.system.user.create({
        data: { email: normalised, fullName, status: 'INVITED' },
      });
    } catch (error) {
      // Two requests created the same user concurrently: use the winner's row.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.system.user.findUniqueOrThrow({ where: { email: normalised } });
      }
      throw error;
    }
  }

  async updateProfile(
    userId: string,
    changes: { fullName?: string; phone?: string | null; preferredLocale?: string | null },
  ): Promise<User> {
    return this.system.user.update({ where: { id: userId }, data: changes });
  }
}
