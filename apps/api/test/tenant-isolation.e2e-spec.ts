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

    // Phase 1 tables
    await owner.businessSetting.createMany({
      data: [{ tenantId: tenantA }, { tenantId: tenantB, invoicePrefix: 'BBB' }],
    });
    const branchB = await owner.branch.findFirstOrThrow({ where: { tenantId: tenantB } });
    await owner.branchSetting.create({
      data: { tenantId: tenantB, branchId: branchB.id, invoicePrefix: 'B1' },
    });
    await owner.auditLog.createMany({
      data: [
        { tenantId: tenantA, action: 'test.created', entityType: 'test' },
        { tenantId: tenantB, action: 'test.created', entityType: 'test' },
        { tenantId: null, action: 'test.platform-event', entityType: 'test' },
      ],
    });
    await owner.authSession.create({
      data: {
        userId: userA,
        refreshTokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
        expiresAt: new Date(Date.now() + 60_000),
        absoluteExpiresAt: new Date(Date.now() + 60_000),
      },
    });

    // Phase 2 tables: one row of each in business B only.
    const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h));
    const b = { tenantId: tenantB };
    await owner.branchBusinessHours.create({
      data: { ...b, branchId: branchB.id, weekday: 1, openMinute: 540, closeMinute: 1080 },
    });
    await owner.branchClosure.create({
      data: { ...b, branchId: branchB.id, date: new Date(Date.UTC(2030, 0, 1)) },
    });
    const customerB = await owner.customer.create({ data: { ...b, fullName: 'B Client' } });
    await owner.customerNote.create({ data: { ...b, customerId: customerB.id, body: 'secret' } });
    const resourceB = await owner.resource.create({
      data: { ...b, branchId: branchB.id, name: 'B chair', type: 'CHAIR' },
    });
    const categoryB = await owner.serviceCategory.create({ data: { ...b, name: 'B hair' } });
    const serviceB = await owner.service.create({
      data: { ...b, categoryId: categoryB.id, name: 'B cut', durationMinutes: 30, price: '100' },
    });
    const addonB = await owner.service.create({
      data: { ...b, name: 'B wash', durationMinutes: 15, price: '50' },
    });
    await owner.serviceBranchPrice.create({
      data: { ...b, serviceId: serviceB.id, branchId: branchB.id, price: '120' },
    });
    await owner.serviceAddon.create({
      data: { ...b, serviceId: serviceB.id, addonServiceId: addonB.id },
    });
    await owner.serviceResource.create({
      data: { ...b, serviceId: serviceB.id, resourceId: resourceB.id },
    });
    const employeeB = await owner.employee.create({
      data: { ...b, branchId: branchB.id, fullName: 'B Stylist' },
    });
    await owner.employeeService.create({
      data: { ...b, employeeId: employeeB.id, serviceId: serviceB.id },
    });
    await owner.employeeShift.create({
      data: {
        ...b,
        employeeId: employeeB.id,
        branchId: branchB.id,
        weekday: 1,
        startMinute: 540,
        endMinute: 1080,
      },
    });
    await owner.employeeLeave.create({
      data: { ...b, employeeId: employeeB.id, type: 'ANNUAL', startsAt: at(0), endsAt: at(23) },
    });
    await owner.employeeAttendance.create({
      data: { ...b, employeeId: employeeB.id, branchId: branchB.id, clockInAt: at(4) },
    });
    const appointmentB = await owner.appointment.create({
      data: {
        ...b,
        branchId: branchB.id,
        customerId: customerB.id,
        startsAt: at(4),
        endsAt: at(5),
      },
    });
    await owner.appointmentLine.create({
      data: {
        ...b,
        appointmentId: appointmentB.id,
        serviceId: serviceB.id,
        employeeId: employeeB.id,
        resourceId: resourceB.id,
        startsAt: at(4),
        endsAt: at(5),
        price: '120',
      },
    });
    await owner.appointmentStatusHistory.create({
      data: { ...b, appointmentId: appointmentB.id, toStatus: 'BOOKED' },
    });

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
    // audit_logs rows stay: the table is append-only even for the owner role.
    await owner.authSession.deleteMany({ where: { userId: userA } });
    const both = { where: { tenantId: { in: [tenantA, tenantB] } } };
    // Phase 2 rows, children first.
    await owner.appointmentStatusHistory.deleteMany(both);
    await owner.appointmentLine.deleteMany(both);
    await owner.appointment.deleteMany(both);
    await owner.employeeAttendance.deleteMany(both);
    await owner.employeeLeave.deleteMany(both);
    await owner.employeeShift.deleteMany(both);
    await owner.employeeService.deleteMany(both);
    await owner.employee.deleteMany(both);
    await owner.serviceResource.deleteMany(both);
    await owner.serviceAddon.deleteMany(both);
    await owner.serviceBranchPrice.deleteMany(both);
    await owner.service.deleteMany(both);
    await owner.serviceCategory.deleteMany(both);
    await owner.resource.deleteMany(both);
    await owner.customerNote.deleteMany(both);
    await owner.customer.deleteMany(both);
    await owner.branchClosure.deleteMany(both);
    await owner.branchBusinessHours.deleteMany(both);
    await owner.branchSetting.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await owner.businessSetting.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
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

  describe('Phase 1 tables', () => {
    it('scopes business and branch settings to the current tenant', async () => {
      const seen = await app.withTenant(tenantA, async (tx) => ({
        business: await tx.businessSetting.findMany({ select: { tenantId: true } }),
        branch: await tx.branchSetting.count(),
        updated: (
          await tx.businessSetting.updateMany({
            where: { tenantId: tenantB },
            data: { invoicePrefix: 'HACK' },
          })
        ).count,
      }));
      expect(seen).toEqual({ business: [{ tenantId: tenantA }], branch: 0, updated: 0 });
      expect(
        (await owner.businessSetting.findUniqueOrThrow({ where: { tenantId: tenantB } }))
          .invoicePrefix,
      ).toBe('BBB');
    });

    it('shows only the tenant’s own audit entries (never platform events)', async () => {
      const tenants = await app.withTenant(tenantA, (tx) =>
        tx.auditLog.findMany({ where: { entityType: 'test' }, select: { tenantId: true } }),
      );
      expect(new Set(tenants.map((r) => r.tenantId))).toEqual(new Set([tenantA]));
      expect(await app.auditLog.count()).toBe(0);
    });

    it('appends audit entries only for the current tenant, and never changes them', async () => {
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.auditLog.create({
            data: { tenantId: tenantB, action: 'test.forged', entityType: 'test' },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.auditLog.create({
            data: { tenantId: null, action: 'test.forged', entityType: 'test' },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.auditLog.updateMany({
            where: { tenantId: tenantA },
            data: { action: 'test.changed' },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) => tx.auditLog.deleteMany({ where: { tenantId: tenantA } })),
      ).rejects.toThrow();
    });

    it('keeps sessions and emailed tokens out of reach of the app role', async () => {
      await expect(app.authSession.count()).rejects.toThrow();
      await expect(app.withTenant(tenantA, (tx) => tx.authSession.count())).rejects.toThrow();
      await expect(app.withTenant(tenantA, (tx) => tx.verificationToken.count())).rejects.toThrow();
    });
  });

  describe('Phase 2 tables', () => {
    const PHASE_2 = [
      'branchBusinessHours',
      'branchClosure',
      'customer',
      'customerNote',
      'resource',
      'serviceCategory',
      'service',
      'serviceBranchPrice',
      'serviceAddon',
      'serviceResource',
      'employee',
      'employeeService',
      'employeeShift',
      'employeeLeave',
      'employeeAttendance',
      'appointment',
      'appointmentLine',
      'appointmentStatusHistory',
    ] as const;
    type Delegate = {
      count(args?: object): Promise<number>;
      updateMany(args: object): Promise<{ count: number }>;
    };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_2)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        customers: (await tx.customer.updateMany({ data: { fullName: 'x' } })).count,
        services: (await tx.service.updateMany({ data: { name: 'x' } })).count,
        appointments: (await tx.appointment.updateMany({ data: { notes: 'x' } })).count,
        lines: (await tx.appointmentLine.deleteMany({})).count,
      }));
      expect(touched).toEqual({ customers: 0, services: 0, appointments: 0, lines: 0 });
    });

    it('cannot create rows in B, nor link A rows to B rows', async () => {
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.customer.create({ data: { tenantId: tenantB, fullName: 'sneaky' } }),
        ),
      ).rejects.toThrow();
      const customerB = await owner.customer.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.customerNote.create({
            data: { tenantId: tenantA, customerId: customerB.id, body: 'cross-tenant' },
          }),
        ),
      ).rejects.toThrow();
    });

    it('keeps appointment status history append-only', async () => {
      await expect(
        owner.appointmentStatusHistory.updateMany({
          where: { tenantId: tenantB },
          data: { reason: 'rewritten' },
        }),
      ).rejects.toThrow();
    });
  });
});
