/**
 * Grants or revokes a platform role (staff of the SaaS operator).
 *
 *   pnpm --filter @salon/api platform:grant <email> SUPER_ADMIN|PLATFORM_ADMIN
 *   pnpm --filter @salon/api platform:grant <email> none
 *
 * There is deliberately no API for the first grant: platform access starts
 * from someone with database access. The user must already have an account,
 * and signs in again for the change to reach their session. Every change is
 * written to the audit log (tenant-less entry).
 *
 * Runs as the migration role (MIGRATION_DATABASE_URL), like the seed.
 */
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PLATFORM_ROLES, type PlatformRoleKey } from '@salon/shared';
import { PrismaClient } from '../src/generated/prisma/client.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const [email, roleArg] = process.argv.slice(2);
const isRole = (value: string | undefined): value is PlatformRoleKey =>
  (PLATFORM_ROLES as readonly string[]).includes(value ?? '');
if (!email || (roleArg !== 'none' && !isRole(roleArg))) {
  console.error(`Usage: platform:grant <email> <${[...PLATFORM_ROLES, 'none'].join('|')}>`);
  process.exit(2);
}
const role: PlatformRoleKey | null = isRole(roleArg) ? roleArg : null;

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error('MIGRATION_DATABASE_URL is required');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

try {
  const normalised = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalised } });
  if (!user) {
    console.error(`No account for ${normalised}. They must sign up first.`);
    process.exitCode = 1;
  } else if (user.platformRole === role) {
    console.warn(`${normalised} already has platform role ${role ?? 'none'}.`);
  } else {
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { platformRole: role } }),
      prisma.auditLog.create({
        data: {
          tenantId: null,
          actorName: 'platform:grant (database operator)',
          action: 'user.platform-role-changed',
          entityType: 'user',
          entityId: user.id,
          before: { platformRole: user.platformRole },
          after: { platformRole: role },
        },
      }),
    ]);
    console.warn(
      `${normalised}: platform role ${user.platformRole ?? 'none'} → ${role ?? 'none'}. ` +
        'They must sign in again for it to take effect.',
    );
  }
} finally {
  await prisma.$disconnect();
}
