import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { RequestContext } from '../common/context/request-context.js';
import { AppConfigService } from '../config/app-config.service.js';
import { type Prisma, PrismaClient } from '../generated/prisma/client.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Transaction client whose queries are subject to the current tenant's RLS policies. */
export type TenantTransaction = Prisma.TransactionClient;

/**
 * Database access for the API.
 *
 * Connects as the restricted `salon_app` role (DATABASE_URL). That role is
 * subject to row-level security: on every tenant-owned table it can only see
 * rows whose tenant_id equals the `app.tenant_id` setting of the current
 * transaction. Without that setting it sees no tenant rows at all (fail closed).
 *
 * Tenant-scoped work therefore goes through `withTenant()` / `withCurrentTenant()`,
 * which open a transaction and set `app.tenant_id` with `set_config(..., true)`
 * (transaction-local, so it is safe with connection poolers in transaction mode).
 *
 * See docs/05-multi-tenancy-design.md.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(private readonly config: AppConfigService) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL'),
        max: config.get('DATABASE_POOL_MAX'),
        application_name: 'salon-api',
      }),
    });
  }

  /**
   * Fail fast if the runtime role could bypass row-level security. The pool
   * connects lazily, so with DATABASE_ROLE_CHECK=warn/off the API still boots
   * (and reports "not ready") when the database is unreachable.
   */
  async onApplicationBootstrap(): Promise<void> {
    const mode = this.config.get('DATABASE_ROLE_CHECK');
    if (mode === 'off') return;

    let problem: string | undefined;
    try {
      // Superusers and BYPASSRLS roles skip RLS; so do table owners (RLS is not FORCEd).
      const [role] = await this.$queryRaw<
        { rolname: string; rolsuper: boolean; rolbypassrls: boolean; owns_tables: boolean }[]
      >`SELECT r.rolname, r.rolsuper, r.rolbypassrls,
               EXISTS (SELECT 1 FROM pg_tables t
                       WHERE t.schemaname = 'public' AND t.tableowner = current_user) AS owns_tables
          FROM pg_roles r WHERE r.rolname = current_user`;
      if (role && (role.rolsuper || role.rolbypassrls || role.owns_tables)) {
        problem =
          `Database role "${role.rolname}" bypasses row-level security ` +
          '(superuser, BYPASSRLS or table owner). DATABASE_URL must use the restricted ' +
          'salon_app role (docs/05-multi-tenancy-design.md).';
      }
    } catch (error) {
      problem = `Could not verify the database role: ${(error as Error).message}`;
    }

    if (!problem) return;
    if (mode === 'enforce') throw new Error(problem);
    this.logger.error(problem);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Run `work` in a transaction scoped to `tenantId`. Every query made through
   * `tx` is filtered by RLS to that tenant, including inserts (WITH CHECK).
   */
  async withTenant<T>(
    tenantId: string,
    work: (tx: TenantTransaction) => Promise<T>,
    options?: { timeoutMs?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    if (!UUID_PATTERN.test(tenantId)) {
      throw new Error('withTenant() requires a tenant UUID');
    }
    return this.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return work(tx);
      },
      { timeout: options?.timeoutMs ?? 10_000, isolationLevel: options?.isolationLevel },
    );
  }

  /** `withTenant()` for the tenant of the authenticated request (403 if none). */
  withCurrentTenant<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    return this.withTenant(RequestContext.requireTenantId(), work);
  }
}
