/**
 * Seeds global reference data. Idempotent: safe to run on every deploy.
 *
 * Phase 0 seeds only the permission catalog. It does NOT create tenants or
 * users — tenants are created through the onboarding flow (Phase 1), which also
 * copies the system roles into the new tenant.
 *
 * Runs as the migration role (MIGRATION_DATABASE_URL), never the app role.
 */
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PERMISSION_CATALOG } from '@salon/shared';
import { PrismaClient } from '../src/generated/prisma/client.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error('MIGRATION_DATABASE_URL is required to seed');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

async function main(): Promise<void> {
  for (const permission of PERMISSION_CATALOG) {
    await prisma.permission.upsert({
      where: { key: permission.key },
      create: permission,
      update: { scope: permission.scope, description: permission.description },
    });
  }
  // Permissions removed from the catalog are left in place deliberately:
  // deleting them would cascade-fail on role_permissions. Retire them with a migration.
  console.warn(`Seeded ${PERMISSION_CATALOG.length} permissions.`);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
