import { AsyncLocalStorage } from 'node:async_hooks';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { PlatformRoleKey } from '@salon/shared';

/**
 * The authenticated actor of a request, resolved by JwtAuthGuard from a
 * verified access token and the database — never from client-supplied
 * headers or body.
 */
export interface RequestPrincipal {
  userId: string;
  /** The auth session (refresh-token family) the access token belongs to. */
  sessionId: string;
  /** Active tenant chosen at sign-in / tenant switch. Null for tenant-less sessions. */
  tenantId: string | null;
  platformRole: PlatformRoleKey | null;
  /** Branches the user may act in, or 'ALL' (membership.all_branches). */
  branchAccess: 'ALL' | readonly string[];
  /** Tenant permissions in the active tenant, plus platform permissions. */
  permissions: ReadonlySet<string>;
  /** Snapshot for audit entries. */
  fullName: string;
  email: string;
  /** Country and timezone of the active tenant (null for tenant-less sessions). */
  tenantRegion?: TenantRegion | null;
  /**
   * Set for work done for no signed-in user (the public booking page, Phase 9;
   * background jobs that reuse request-scoped services): what acts, e.g.
   * "online-booking". Such a principal holds no permissions, its `userId` is
   * not a user (`RequestContext.actor()` reports none), and it is confined to
   * one tenant.
   */
  service?: string;
}

/** Who did something, for `created_by` columns and history: null user for services. */
export interface RequestActor {
  userId: string | null;
  name: string | null;
}

/** The `userId` of a service principal: never a real user (the nil UUID). */
export const SERVICE_USER_ID = '00000000-0000-0000-0000-000000000000';

/**
 * A principal for work done by the platform itself inside one business: no
 * permissions, every branch (it acts on what the business offers publicly).
 */
export function servicePrincipal(input: {
  service: string;
  displayName: string;
  tenantId: string;
  tenantRegion: TenantRegion;
}): RequestPrincipal {
  return {
    userId: SERVICE_USER_ID,
    sessionId: '',
    tenantId: input.tenantId,
    platformRole: null,
    branchAccess: 'ALL',
    permissions: new Set(),
    fullName: input.displayName,
    email: '',
    tenantRegion: input.tenantRegion,
    service: input.service,
  };
}

/** Where the active business is: phone numbers and wall-clock times depend on it. */
export interface TenantRegion {
  /** ISO 3166-1 alpha-2, the default region for national phone numbers. */
  countryCode: string;
  /** IANA timezone; a branch timezone overrides it for that branch. */
  timezone: string;
}

export interface RequestContextStore {
  requestId: string;
  ip?: string;
  userAgent?: string;
  principal?: RequestPrincipal;
}

const storage = new AsyncLocalStorage<RequestContextStore>();

/**
 * Per-request context carried through async calls with AsyncLocalStorage, so
 * services and the database layer can read the current tenant without it being
 * threaded through every method signature.
 */
export const RequestContext = {
  run<T>(store: RequestContextStore, callback: () => T): T {
    return storage.run(store, callback);
  },

  current(): RequestContextStore | undefined {
    return storage.getStore();
  },

  requestId(): string | undefined {
    return storage.getStore()?.requestId;
  },

  setPrincipal(principal: RequestPrincipal): void {
    const store = storage.getStore();
    if (!store) {
      throw new Error('RequestContext.setPrincipal() called outside a request');
    }
    store.principal = principal;
  },

  principal(): RequestPrincipal | undefined {
    return storage.getStore()?.principal;
  },

  /**
   * Runs `callback` as `principal`, keeping the request id, IP and user agent
   * of the current request (if any). The principal applies to `callback`
   * only: the rest of the request is unaffected.
   */
  runAs<T>(principal: RequestPrincipal, callback: () => T): T {
    const current = storage.getStore();
    return storage.run(
      {
        requestId: current?.requestId ?? 'job',
        ...(current?.ip ? { ip: current.ip } : {}),
        ...(current?.userAgent ? { userAgent: current.userAgent } : {}),
        principal,
      },
      callback,
    );
  },

  /**
   * Who is acting, for `created_by` columns and history entries: the signed-in
   * user, or for a service principal no user and the service's display name.
   */
  actor(): RequestActor {
    const principal = storage.getStore()?.principal;
    if (!principal) return { userId: null, name: null };
    if (principal.service) return { userId: null, name: principal.fullName };
    return { userId: principal.userId, name: principal.fullName };
  },

  /** The authenticated principal. Throws 401 on unauthenticated requests. */
  requirePrincipal(): RequestPrincipal {
    const principal = storage.getStore()?.principal;
    if (!principal) throw new UnauthorizedException('Authentication required');
    return principal;
  },

  /**
   * The current tenant id. Throws 403 when the request has no tenant context,
   * so tenant-scoped code can never silently run unscoped.
   */
  requireTenantId(): string {
    const tenantId = storage.getStore()?.principal?.tenantId;
    if (!tenantId) {
      throw new ForbiddenException('No active business selected for this request');
    }
    return tenantId;
  },

  /** Country and timezone of the active tenant. Throws 403 without a tenant. */
  requireTenantRegion(): TenantRegion {
    RequestContext.requireTenantId();
    const region = storage.getStore()?.principal?.tenantRegion;
    if (!region) throw new Error('Tenant region missing from the principal');
    return region;
  },

  /** Whether the principal holds `permission` in the active tenant. */
  hasPermission(permission: string): boolean {
    return storage.getStore()?.principal?.permissions.has(permission) ?? false;
  },

  /** Whether the principal may act in `branchId` (branch-level access, ADR-007). */
  canAccessBranch(branchId: string): boolean {
    const access = storage.getStore()?.principal?.branchAccess;
    if (!access) return false;
    return access === 'ALL' || access.includes(branchId);
  },

  /** 403 unless the principal may act in `branchId`. Use for writes. */
  assertBranchAccess(branchId: string): void {
    if (!RequestContext.canAccessBranch(branchId)) {
      throw new ForbiddenException('You do not have access to this branch');
    }
  },

  /** Branch ids to filter reads by, or null when the principal sees every branch. */
  branchFilter(): readonly string[] | null {
    const access = RequestContext.requirePrincipal().branchAccess;
    return access === 'ALL' ? null : access;
  },
};
