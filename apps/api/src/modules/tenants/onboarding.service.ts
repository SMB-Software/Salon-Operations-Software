import { HttpStatus, Injectable } from '@nestjs/common';
import {
  OWNER_ROLE_KEY,
  SUPPORTED_LOCALES,
  type OnboardingDefaults,
  type TenantProfile,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { generateToken } from '../../common/crypto/tokens.js';
import {
  businessRule,
  conflict,
  ReasonedException,
} from '../../common/errors/reasoned.exception.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { SystemPrismaService } from '../../database/system-prisma.service.js';
import { Prisma, type Tenant } from '../../generated/prisma/client.js';
import { RolesService } from '../access-control/roles.service.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { IdentityService } from '../users/identity/identity.service.js';
import { MembersService } from '../users/members.service.js';
import type { OnboardTenantDto } from './dto/tenant.dto.js';
import { isReservedSlug, slugCandidate, slugify } from './slug.js';
import { toTenantProfile } from './tenants.mapper.js';

const FALLBACK_SLUG = 'business';
const MAX_NUMBERED_CANDIDATES = 20;

/**
 * Creates a business (FR-1): tenant, business settings, first branch, the
 * system roles and the founding owner, in one system transaction. Either all
 * of it exists afterwards or none of it does.
 *
 * Runs on the system connection because the tenant doesn't exist yet, so no
 * tenant-scoped (RLS) transaction can be opened for it.
 */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly system: SystemPrismaService,
    private readonly config: AppConfigService,
    private readonly identity: IdentityService,
    private readonly roles: RolesService,
    private readonly branches: BranchesService,
    private readonly members: MembersService,
    private readonly audit: AuditService,
  ) {}

  defaults(): OnboardingDefaults {
    return {
      countryCode: this.config.get('PLATFORM_DEFAULT_COUNTRY'),
      currencyCode: this.config.get('PLATFORM_DEFAULT_CURRENCY'),
      timezone: this.config.get('PLATFORM_DEFAULT_TIMEZONE'),
      defaultLocale: this.config.get('PLATFORM_DEFAULT_LOCALE'),
      supportedLocales: [...SUPPORTED_LOCALES],
    };
  }

  async onboard(dto: OnboardTenantDto): Promise<TenantProfile> {
    const principal = RequestContext.requirePrincipal();
    const user = await this.identity.findById(principal.userId);
    if (!user?.emailVerifiedAt) {
      throw new ReasonedException(
        HttpStatus.FORBIDDEN,
        'Verify your email address before creating a business',
        'EMAIL_NOT_VERIFIED',
      );
    }
    const limit = this.config.get('MAX_TENANTS_PER_USER');
    if ((await this.identity.countOwnedTenants(user.id)) >= limit) {
      throw businessRule('TENANT_LIMIT', `You can own at most ${limit} businesses`);
    }

    const requested = dto.business.slug;
    if (requested && isReservedSlug(requested)) {
      throw conflict('SLUG_TAKEN', 'This address is not available');
    }
    let slug = requested ?? (await this.freeSlug(dto.business.name));

    // A generated slug can still be taken by a concurrent sign-up between the
    // lookup and the insert: retry once with a random suffix.
    for (let attempt = 0; ; attempt += 1) {
      try {
        const tenant = await this.create(dto, slug, user.id);
        return toTenantProfile(tenant);
      } catch (error) {
        const slugClash =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002' &&
          JSON.stringify(error.meta ?? {}).includes('slug');
        if (!slugClash) throw error;
        if (requested || attempt > 0) {
          throw conflict('SLUG_TAKEN', 'This address is already used by another business');
        }
        slug = withRandomSuffix(slug);
      }
    }
  }

  private create(dto: OnboardTenantDto, slug: string, userId: string): Promise<Tenant> {
    const { slug: _ignored, ...business } = dto.business;
    return this.system.transaction(async (tx) => {
      const tenant = await tx.tenant.create({ data: { ...business, slug } });
      await tx.businessSetting.create({ data: { tenantId: tenant.id, updatedById: userId } });

      const roleIds = await this.roles.seedSystemRoles(tx, tenant.id);
      const ownerRoleId = roleIds.get(OWNER_ROLE_KEY);
      if (!ownerRoleId) throw new Error(`System role "${OWNER_ROLE_KEY}" is not defined`);
      await this.members.addFoundingOwner(tx, tenant.id, userId, ownerRoleId);

      const principal = RequestContext.requirePrincipal();
      const actor = { userId, fullName: principal.fullName, email: principal.email };
      await this.audit.record(tx, {
        action: 'tenant.created',
        entityType: 'tenant',
        entityId: tenant.id,
        tenantId: tenant.id,
        actor,
        after: { name: tenant.name, slug: tenant.slug },
      });
      await this.branches.createInitial(tx, tenant.id, dto.branch, actor);
      return tenant;
    });
  }

  /** The first free, unreserved slug derived from the business name. */
  private async freeSlug(name: string): Promise<string> {
    const base = slugify(name) || FALLBACK_SLUG;
    const taken = new Set(
      (
        await this.system.tenant.findMany({
          where: { slug: { startsWith: base } },
          select: { slug: true },
        })
      ).map((t) => t.slug),
    );
    for (let attempt = 1; attempt <= MAX_NUMBERED_CANDIDATES; attempt += 1) {
      const candidate = slugCandidate(base, attempt);
      if (!taken.has(candidate) && !isReservedSlug(candidate)) return candidate;
    }
    return withRandomSuffix(base);
  }
}

/** `base-x7k2q9`, within the slug length limit. */
const withRandomSuffix = (base: string): string => {
  const suffix = generateToken()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 6);
  return `${base.slice(0, 56).replace(/-+$/, '')}-${suffix}`;
};
