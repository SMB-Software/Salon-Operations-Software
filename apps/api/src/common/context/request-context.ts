import { AsyncLocalStorage } from 'node:async_hooks';
import { ForbiddenException } from '@nestjs/common';

/**
 * The authenticated actor of a request, resolved by the auth guard (Phase 1)
 * from a verified access token — never from client-supplied headers or body.
 */
export interface RequestPrincipal {
  userId: string;
  /** Active tenant chosen at sign-in / tenant switch. Null for platform-only sessions. */
  tenantId: string | null;
  /** Branches the user may act in, or 'ALL' (membership.all_branches). */
  branchAccess: 'ALL' | readonly string[];
  permissions: ReadonlySet<string>;
}

export interface RequestContextStore {
  requestId: string;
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
};
