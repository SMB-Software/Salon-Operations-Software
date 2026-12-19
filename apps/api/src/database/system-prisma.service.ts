import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfigService } from '../config/app-config.service.js';
import { type Prisma, PrismaClient } from '../generated/prisma/client.js';

/** Transaction client of the system connection. Not filtered by RLS. */
export type SystemTransaction = Prisma.TransactionClient;

/**
 * Database access for work that is cross-tenant by nature: sign-in (the tenant
 * is unknown until the user is found), sessions and emailed tokens, onboarding
 * (the tenant doesn't exist yet) and platform administration.
 *
 * Connects as `salon_system` (DATABASE_SYSTEM_URL), which has BYPASSRLS but is
 * not a superuser and owns no tables, with grants limited to what those flows
 * need (see the Phase 1 migration).
 *
 * Only the `auth`, `users` (identity), `tenants` (onboarding) and `platform`
 * modules may inject it. ESLint enforces this (apps/api/eslint.config.js).
 * Everything else uses PrismaService, which is subject to RLS.
 */
@Injectable()
export class SystemPrismaService
  extends PrismaClient
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SystemPrismaService.name);

  constructor(private readonly config: AppConfigService) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_SYSTEM_URL'),
        max: config.get('DATABASE_SYSTEM_POOL_MAX'),
        application_name: 'salon-api-system',
      }),
    });
  }

  /**
   * The system role must not be a superuser or a table owner: both would
   * also escape the GRANTs that limit what it can touch.
   */
  async onApplicationBootstrap(): Promise<void> {
    const mode = this.config.get('DATABASE_ROLE_CHECK');
    if (mode === 'off') return;

    let problem: string | undefined;
    try {
      const [role] = await this.$queryRaw<
        { rolname: string; rolsuper: boolean; rolbypassrls: boolean; owns_tables: boolean }[]
      >`SELECT r.rolname, r.rolsuper, r.rolbypassrls,
               EXISTS (SELECT 1 FROM pg_tables t
                       WHERE t.schemaname = 'public' AND t.tableowner = current_user) AS owns_tables
          FROM pg_roles r WHERE r.rolname = current_user`;
      if (role && (role.rolsuper || role.owns_tables)) {
        problem =
          `Database role "${role.rolname}" of DATABASE_SYSTEM_URL is a superuser or owns tables. ` +
          'It must be the restricted salon_system role (docs/05-multi-tenancy-design.md).';
      } else if (role && !role.rolbypassrls) {
        problem =
          `Database role "${role.rolname}" of DATABASE_SYSTEM_URL lacks BYPASSRLS; ` +
          'sign-in and onboarding would see no rows.';
      }
    } catch (error) {
      problem = `Could not verify the system database role: ${(error as Error).message}`;
    }

    if (!problem) return;
    if (mode === 'enforce') throw new Error(problem);
    this.logger.error(problem);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** Run `work` in one transaction on the system connection. */
  transaction<T>(
    work: (tx: SystemTransaction) => Promise<T>,
    options?: { timeoutMs?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    return this.$transaction(work, {
      timeout: options?.timeoutMs ?? 10_000,
      isolationLevel: options?.isolationLevel,
    });
  }
}
