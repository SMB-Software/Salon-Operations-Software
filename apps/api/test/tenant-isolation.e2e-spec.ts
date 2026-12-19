/**
 * Proves row-level security isolates tenants. Requires a migrated database:
 *   TEST_DATABASE_URL            → salon_app role (the API's runtime role)
 *   TEST_MIGRATION_DATABASE_URL  → owner role, used only to arrange fixtures
 * Skipped when they are not set (CI provides them).
 */
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfigModule } from '../src/config/config.module.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

const ownerUrl = process.env.TEST_MIGRATION_DATABASE_URL;
const enabled = Boolean(process.env.TEST_DATABASE_URL && ownerUrl);

describe.skipIf(!enabled)('tenant isolation (row-level security)', () => {
  let owner: PrismaClient;
  let app: PrismaService;
  let closeApp: () => Promise<void>;
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();

  const tenantData = (id: string, slug: string) => ({
    id,
    name: slug,
    slug,
    countryCode: 'LK',
    currencyCode: 'LKR',
    timezone: 'Asia/Colombo',
    defaultLocale: 'en-LK',
  });

  beforeAll(async () => {
    owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl! }) });
    await owner.tenant.createMany({
      data: [
        tenantData(tenantA, `test-a-${tenantA.slice(0, 8)}`),
        tenantData(tenantB, `test-b-${tenantB.slice(0, 8)}`),
      ],
    });
    await owner.branch.createMany({
      data: [
        { tenantId: tenantA, name: 'A main', code: 'A1' },
        { tenantId: tenantB, name: 'B main', code: 'B1' },
      ],
    });
    await owner.user.create({
      data: { id: userA, email: `a-${tenantA.slice(0, 8)}@test.local`, fullName: 'A Owner' },
    });
    await owner.tenantMembership.create({ data: { tenantId: tenantA, userId: userA } });

    const moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule],
    }).compile();
    const nest = moduleRef.createNestApplication({ logger: ['error'] });
    await nest.init(); // runs the RLS role check in enforce mode
    app = nest.get(PrismaService);
    closeApp = () => nest.close();
  });

  afterAll(async () => {
    await closeApp?.();
    if (!owner) return;
    await owner.tenantMembership.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await owner.user.deleteMany({ where: { id: userA } });
    await owner.branch.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await owner.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await owner.$disconnect();
  });

  it('sees no tenant data without a tenant context (fail closed)', async () => {
    expect(await app.branch.count()).toBe(0);
    expect(await app.tenant.count()).toBe(0);
    expect(await app.user.count()).toBe(0);
  });

  it('sees only the current tenant inside withTenant()', async () => {
    const result = await app.withTenant(tenantA, async (tx) => ({
      branches: await tx.branch.findMany({ select: { tenantId: true } }),
      tenants: await tx.tenant.findMany({ select: { id: true } }),
      users: await tx.user.findMany({ select: { id: true } }),
    }));
    expect(result.branches.map((b) => b.tenantId)).toEqual([tenantA]);
    expect(result.tenants.map((t) => t.id)).toEqual([tenantA]);
    expect(result.users.map((u) => u.id)).toEqual([userA]);
  });

  it('cannot write rows into another tenant', async () => {
    await expect(
      app.withTenant(tenantA, (tx) =>
        tx.branch.create({ data: { tenantId: tenantB, name: 'sneaky', code: 'X1' } }),
      ),
    ).rejects.toThrow();
    expect(await owner.branch.count({ where: { code: 'X1' } })).toBe(0);
  });

  it('cannot update or delete another tenant’s rows', async () => {
    const touched = await app.withTenant(tenantA, async (tx) => ({
      updated: (await tx.branch.updateMany({ where: { tenantId: tenantB }, data: { name: 'x' } }))
        .count,
      deleted: (await tx.branch.deleteMany({ where: { tenantId: tenantB } })).count,
    }));
    expect(touched).toEqual({ updated: 0, deleted: 0 });
  });

  it('does not leak the tenant setting past the transaction', async () => {
    await app.withTenant(tenantA, (tx) => tx.branch.count());
    expect(await app.branch.count()).toBe(0);
  });

  it('composite foreign keys reject cross-tenant links even for the owner role', async () => {
    const branchB = await owner.branch.findFirstOrThrow({ where: { tenantId: tenantB } });
    await expect(
      owner.membershipBranch.create({
        data: { tenantId: tenantA, userId: userA, branchId: branchB.id },
      }),
    ).rejects.toThrow();
  });
});
