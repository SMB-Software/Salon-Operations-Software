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
