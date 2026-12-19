import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 does not read .env files itself. Load apps/api/.env when present;
// in CI and production the variables come from the real environment.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

/**
 * The Prisma CLI (migrate, studio, db seed) connects with MIGRATION_DATABASE_URL:
 * a direct (non-pooled) connection as the schema-owner role. The running API
 * never uses this URL — it connects as the restricted `salon_app` role through
 * DATABASE_URL (see src/database/prisma.service.ts).
 *
 * `prisma generate` and `prisma validate` do not need a database, so the URL
 * may be absent for those commands.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.MIGRATION_DATABASE_URL ?? '',
  },
});
