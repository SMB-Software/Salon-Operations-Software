/**
 * Phase 1 acceptance journey (docs/15-development-roadmap.md): an owner signs
 * up, creates a business, adds a branch and invites a receptionist limited to
 * that branch; a second business is never visible; the last owner is
 * protected; every change lands in the audit log; platform staff can suspend
 * a business. Requires the test database (see test/setup-env.ts).
 */
import {
  API,
  bearer,
  type Business,
  createBusiness,
  createTestApp,
  dbEnabled,
  PASSWORD,
  roleId,
  type Session,
  signIn,
  signUp,
  switchTenant,
  type TestApp,
  tokenFor,
  uniqueEmail,
} from './support/harness.js';

describe.skipIf(!dbEnabled)('core platform (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let secondBranchId: string;
  let receptionist: Session;
  let receptionistEmail: string;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('onboarding', () => {
    it('suggests Sri Lankan defaults', async () => {
      const session = await signUp(t, uniqueEmail('defaults'));
      const res = await t.http
        .get(`${API}/tenants/onboarding-defaults`)
        .set(bearer(session))
        .expect(200);
      expect(res.body.data).toMatchObject({
        countryCode: 'LK',
        currencyCode: 'LKR',
        timezone: 'Asia/Colombo',
        supportedLocales: expect.arrayContaining(['en-LK', 'si-LK', 'ta-LK']),
      });
    });

    it('creates the business, its first branch, roles and owner in one step', async () => {
      const signedUp = await signUp(t, uniqueEmail('owner'), 'Dilani Owner');
      const created = await createBusiness(t, signedUp, 'Lotus Hair & Beauty');
      owner = created.session;
      business = created.business;
      expect(business.slug).toMatch(/^lotus-hair-and-beauty/);

      const me = await t.http.get(`${API}/auth/me`).set(bearer(owner)).expect(200);
      expect(me.body.data.activeTenant).toMatchObject({
        id: business.tenantId,
        currencyCode: 'LKR',
      });
      expect(me.body.data.branchAccess).toBe('ALL');
      expect(me.body.data.permissions).toEqual(
        expect.arrayContaining([
          'branches.manage',
          'users.manage',
          'roles.manage',
          'audit-logs.view',
        ]),
      );
      expect(me.body.data.tenants).toEqual([
        expect.objectContaining({ id: business.tenantId, roles: ['Business Owner'] }),
      ]);

      const roles = await t.http.get(`${API}/roles`).set(bearer(owner)).expect(200);
      expect(roles.body.data.map((r: { key: string }) => r.key)).toEqual(
        expect.arrayContaining(['business-owner', 'receptionist', 'branch-manager']),
      );
    });

    it('generates a different slug for the same name and refuses a taken one', async () => {
      const other = await signUp(t, uniqueEmail('samename'));
      const res = await t.http
        .post(`${API}/tenants`)
        .set(bearer(other))
        .send({
          business: {
            name: 'Lotus Hair & Beauty',
            countryCode: 'LK',
            currencyCode: 'LKR',
            timezone: 'Asia/Colombo',
            defaultLocale: 'en-LK',
          },
          branch: { name: 'Main', code: 'MAIN' },
        })
        .expect(201);
      expect(res.body.data.slug).not.toBe(business.slug);

      const taken = await t.http
        .post(`${API}/tenants`)
        .set(bearer(other))
        .send({
          business: {
            name: 'Copycat',
            slug: business.slug,
            countryCode: 'LK',
            currencyCode: 'LKR',
            timezone: 'Asia/Colombo',
            defaultLocale: 'en-LK',
          },
          branch: { name: 'Main', code: 'MAIN' },
        })
        .expect(409);
      expect(taken.body.error.details._reason).toEqual(['SLUG_TAKEN']);
    });

    it('requires a verified email address', async () => {
      const email = uniqueEmail('unverified');
      const user = await t.owner.user.create({
        data: {
          email,
          fullName: 'Unverified',
          status: 'ACTIVE',
          passwordHash: (await t.owner.user.findFirstOrThrow({ where: { id: owner.userId } }))
            .passwordHash,
        },
      });
      const session = await signIn(t, email, PASSWORD);
      expect(session.userId).toBe(user.id);
      const res = await t.http
        .post(`${API}/tenants`)
        .set(bearer(session))
        .send({
          business: {
            name: 'Too Soon',
            countryCode: 'LK',
            currencyCode: 'LKR',
            timezone: 'Asia/Colombo',
            defaultLocale: 'en-LK',
          },
          branch: { name: 'Main', code: 'MAIN' },
        })
        .expect(403);
      expect(res.body.error.details._reason).toEqual(['EMAIL_NOT_VERIFIED']);
    });

    it('validates the request', async () => {
      const res = await t.http
        .post(`${API}/tenants`)
        .set(bearer(owner))
        .send({ business: { name: '', countryCode: 'XX' }, branch: {} })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('branches and settings', () => {
    it('adds a second branch', async () => {
      const res = await t.http
        .post(`${API}/branches`)
        .set(bearer(owner))
        .send({ name: 'Kandy', code: 'KDY', city: 'Kandy' })
        .expect(201);
      secondBranchId = res.body.data.id;
      const list = await t.http.get(`${API}/branches`).set(bearer(owner)).expect(200);
      expect(list.body.meta.totalItems).toBe(2);
    });

    it('never reuses a branch code', async () => {
      const res = await t.http
        .post(`${API}/branches`)
        .set(bearer(owner))
        .send({ name: 'Kandy 2', code: 'KDY' })
        .expect(409);
      expect(res.body.error.details._reason).toEqual(['BRANCH_CODE_TAKEN']);
    });

    it('updates business settings and the profile', async () => {
      const settings = await t.http
        .patch(`${API}/settings`)
        .set(bearer(owner))
        .send({ invoicePrefix: 'lhb', serviceChargeRate: '10', phone: '+94112345678' })
        .expect(200);
      expect(settings.body.data).toMatchObject({ invoicePrefix: 'LHB', phone: '+94112345678' });
      expect(Number(settings.body.data.serviceChargeRate)).toBe(10);

      const profile = await t.http
        .patch(`${API}/tenants/current`)
        .set(bearer(owner))
        .send({ legalName: 'Lotus Hair & Beauty (Pvt) Ltd' })
        .expect(200);
      expect(profile.body.data.legalName).toBe('Lotus Hair & Beauty (Pvt) Ltd');
    });

    it('keeps at least one active branch', async () => {
      await t.http
        .post(`${API}/branches/${secondBranchId}/deactivate`)
        .set(bearer(owner))
        .expect(200);
      const res = await t.http
        .post(`${API}/branches/${business.branchId}/deactivate`)
        .set(bearer(owner))
        .expect(422);
      expect(res.body.error.details._reason).toEqual(['LAST_ACTIVE_BRANCH']);
      await t.http
        .post(`${API}/branches/${secondBranchId}/activate`)
        .set(bearer(owner))
        .expect(200);
    });
  });

  describe('team', () => {
    it('invites a receptionist limited to one branch', async () => {
      receptionistEmail = uniqueEmail('reception');
      const res = await t.http
        .post(`${API}/users/invitations`)
        .set(bearer(owner))
        .send({
          email: receptionistEmail,
          fullName: 'Sanduni Reception',
          roleIds: [await roleId(t, owner, 'receptionist')],
          allBranches: false,
          branchIds: [secondBranchId],
        })
        .expect(201);
      expect(res.body.data).toMatchObject({ status: 'INVITED', allBranches: false });

      const again = await t.http
        .post(`${API}/users/invitations`)
        .set(bearer(owner))
        .send({
          email: receptionistEmail,
          fullName: 'Sanduni Reception',
          roleIds: [await roleId(t, owner, 'receptionist')],
          allBranches: false,
          branchIds: [secondBranchId],
        })
        .expect(409);
      expect(again.body.error.details._reason).toEqual(['ALREADY_INVITED']);
    });

    it('lets the invitee preview and accept, then signs them in', async () => {
      const token = tokenFor(t, receptionistEmail);
      const preview = await t.http
        .post(`${API}/auth/accept-invite/preview`)
        .send({ token })
        .expect(200);
      expect(preview.body.data).toMatchObject({
        email: receptionistEmail,
        tenantName: 'Lotus Hair & Beauty',
        requiresPassword: true,
      });

      const res = await t.http
        .post(`${API}/auth/accept-invite`)
        .send({ token, password: PASSWORD })
        .expect(200);
      expect(res.body.data.auth.me.activeTenant.id).toBe(business.tenantId);
      expect(res.body.data.auth.me.branchAccess).toEqual([secondBranchId]);
      receptionist = {
        userId: res.body.data.auth.me.user.id,
        email: receptionistEmail,
        accessToken: res.body.data.auth.accessToken,
        cookie: '',
      };
    });

    it('confines the receptionist to their branch and permissions', async () => {
      const branches = await t.http.get(`${API}/branches`).set(bearer(receptionist)).expect(200);
      expect(branches.body.data.map((b: { id: string }) => b.id)).toEqual([secondBranchId]);
      await t.http
        .get(`${API}/branches/${business.branchId}`)
        .set(bearer(receptionist))
        .expect(404);

      await t.http
        .post(`${API}/branches`)
        .set(bearer(receptionist))
        .send({ name: 'X', code: 'X1' })
        .expect(403);
      await t.http.get(`${API}/users`).set(bearer(receptionist)).expect(403);
      await t.http.get(`${API}/roles`).set(bearer(receptionist)).expect(403);
      await t.http
        .patch(`${API}/settings`)
        .set(bearer(receptionist))
        .send({ invoicePrefix: 'X' })
        .expect(403);
      await t.http.get(`${API}/audit-logs`).set(bearer(receptionist)).expect(403);
      await t.http.get(`${API}/platform/tenants`).set(bearer(receptionist)).expect(403);
    });

    it('stops a branch manager granting more than they hold', async () => {
      const managerEmail = uniqueEmail('manager');
      await t.http
        .post(`${API}/users/invitations`)
        .set(bearer(owner))
        .send({
          email: managerEmail,
          fullName: 'Branch Manager',
          roleIds: [await roleId(t, owner, 'branch-manager')],
          allBranches: false,
          branchIds: [secondBranchId],
        })
        .expect(201);
      const accepted = await t.http
        .post(`${API}/auth/accept-invite`)
        .send({ token: tokenFor(t, managerEmail), password: PASSWORD })
        .expect(200);
      const manager = accepted.body.data.auth.accessToken as string;

      // branch-manager holds users.view but not users.manage / roles.manage.
      await t.http.get(`${API}/users`).set(bearer(manager)).expect(200);
      await t.http
        .patch(`${API}/users/${receptionist.userId}`)
        .set(bearer(manager))
        .send({ roleIds: [await roleId(t, owner, 'business-owner')] })
        .expect(403);
      await t.http
        .post(`${API}/roles`)
        .set(bearer(manager))
        .send({ name: 'Super', permissions: ['users.manage'] })
        .expect(403);
    });

    it('ends access immediately when a member is suspended', async () => {
      await t.http
        .post(`${API}/users/${receptionist.userId}/suspend`)
        .set(bearer(owner))
        .expect(200);
      const res = await t.http.get(`${API}/branches`).set(bearer(receptionist)).expect(401);
      expect(res.body.error.details._reason).toEqual(['TENANT_ACCESS_ENDED']);
      await t.http
        .post(`${API}/users/${receptionist.userId}/reactivate`)
        .set(bearer(owner))
        .expect(200);
      // A new sign-in restores access.
      receptionist = await signIn(t, receptionistEmail);
      await t.http.get(`${API}/branches`).set(bearer(receptionist)).expect(200);
    });
  });

  describe('custom roles', () => {
    it('creates, edits and deletes a role, protecting system roles', async () => {
      const created = await t.http
        .post(`${API}/roles`)
        .set(bearer(owner))
        .send({ name: 'Senior Stylist', permissions: ['dashboard.view', 'branches.view'] })
        .expect(201);
      const id = created.body.data.id as string;
      expect(created.body.data).toMatchObject({ key: 'senior-stylist', isSystem: false });

      await t.http
        .patch(`${API}/roles/${id}`)
        .set(bearer(owner))
        .send({ permissions: ['dashboard.view'] })
        .expect(200);
      await t.http.delete(`${API}/roles/${id}`).set(bearer(owner)).expect(204);

      const ownerRole = await roleId(t, owner, 'business-owner');
      const locked = await t.http
        .patch(`${API}/roles/${ownerRole}`)
        .set(bearer(owner))
        .send({ permissions: ['dashboard.view'] })
        .expect(422);
      expect(locked.body.error.details._reason).toEqual(['OWNER_ROLE_LOCKED']);
    });

    it('rejects unknown permissions', async () => {
      await t.http
        .post(`${API}/roles`)
        .set(bearer(owner))
        .send({ name: 'Bad', permissions: ['platform.tenants.manage'] })
        .expect((res) => expect([400, 422]).toContain(res.status));
    });
  });

  describe('tenant isolation over HTTP', () => {
    let other: Session;
    let otherBusiness: Business;

    beforeAll(async () => {
      const signedUp = await signUp(t, uniqueEmail('rival'));
      const created = await createBusiness(t, signedUp, 'Rival Salon');
      other = created.session;
      otherBusiness = created.business;
    });

    it('never shows one business’s data to another', async () => {
      const mine = await t.http.get(`${API}/branches`).set(bearer(other)).expect(200);
      expect(mine.body.data.map((b: { id: string }) => b.id)).toEqual([otherBusiness.branchId]);

      await t.http.get(`${API}/branches/${business.branchId}`).set(bearer(other)).expect(404);
      await t.http.get(`${API}/users/${owner.userId}`).set(bearer(other)).expect(404);
      await t.http
        .patch(`${API}/branches/${business.branchId}`)
        .set(bearer(other))
        .send({ name: 'Hijacked' })
        .expect(404);

      const audit = await t.http.get(`${API}/audit-logs`).set(bearer(other)).expect(200);
      const ids = (audit.body.data as { id: string }[]).map((e) => e.id);
      expect(ids.length).toBeGreaterThan(0);
      const rows = await t.owner.auditLog.findMany({ where: { id: { in: ids } } });
      expect(new Set(rows.map((r) => r.tenantId))).toEqual(new Set([otherBusiness.tenantId]));
    });

    it('refuses to switch into a business you don’t belong to', async () => {
      await t.http
        .post(`${API}/auth/switch-tenant`)
        .set(bearer(other))
        .send({ tenantId: business.tenantId })
        .expect(403);
    });
  });

  describe('owners', () => {
    it('protects the owner from removing themselves and keeps one owner', async () => {
      const ownerRole = await roleId(t, owner, 'business-owner');
      const receptionistRole = await roleId(t, owner, 'receptionist');
      const self = await t.http
        .delete(`${API}/users/${owner.userId}`)
        .set(bearer(owner))
        .expect(422);
      expect(self.body.error.details._reason).toEqual(['SELF_CHANGE']);

      // A second owner may remove the first; then they are the last owner.
      const coOwnerEmail = uniqueEmail('coowner');
      await t.http
        .post(`${API}/users/invitations`)
        .set(bearer(owner))
        .send({
          email: coOwnerEmail,
          fullName: 'Co Owner',
          roleIds: [ownerRole],
          allBranches: true,
        })
        .expect(201);
      const accepted = await t.http
        .post(`${API}/auth/accept-invite`)
        .send({ token: tokenFor(t, coOwnerEmail), password: PASSWORD })
        .expect(200);
      const coOwner = accepted.body.data.auth.accessToken as string;

      await t.http
        .patch(`${API}/users/${owner.userId}`)
        .set(bearer(coOwner))
        .send({ roleIds: [receptionistRole], allBranches: true })
        .expect(200);

      // The demoted founder can no longer manage the team…
      await t.http.get(`${API}/users`).set(bearer(owner)).expect(403);
      // …and the remaining owner can't demote themselves.
      const last = await t.http
        .patch(`${API}/users/${accepted.body.data.auth.me.user.id}`)
        .set(bearer(coOwner))
        .send({ roleIds: [receptionistRole] })
        .expect(422);
      expect(last.body.error.details._reason).toEqual(['SELF_CHANGE']);

      // Restore the founder for the remaining tests.
      await t.http
        .patch(`${API}/users/${owner.userId}`)
        .set(bearer(coOwner))
        .send({ roleIds: [ownerRole] })
        .expect(200);
      owner = await switchTenant(t, await signIn(t, owner.email), business.tenantId);
    });
  });

  describe('audit log', () => {
    it('records every change, newest first, with cursor paging', async () => {
      const first = await t.http
        .get(`${API}/audit-logs`)
        .query({ limit: 5 })
        .set(bearer(owner))
        .expect(200);
      expect(first.body.data).toHaveLength(5);
      expect(first.body.meta).toMatchObject({ limit: 5, nextCursor: expect.any(String) });

      const all: { action: string; createdAt: string }[] = [];
      let cursor: string | null = null;
      do {
        const page: { body: { data: typeof all; meta: { nextCursor: string | null } } } =
          await t.http
            .get(`${API}/audit-logs`)
            .query(cursor ? { limit: 100, cursor } : { limit: 100 })
            .set(bearer(owner))
            .expect(200);
        all.push(...page.body.data);
        cursor = page.body.meta.nextCursor;
      } while (cursor);

      const actions = new Set(all.map((e) => e.action));
      for (const action of [
        'tenant.created',
        'branch.created',
        'settings.updated',
        'tenant.updated',
        'branch.deactivated',
        'member.invited',
        'member.joined',
        'member.suspended',
        'role.created',
        'role.deleted',
      ]) {
        expect(actions, action).toContain(action);
      }
      const times = all.map((e) => Date.parse(e.createdAt));
      expect([...times].sort((a, b) => b - a)).toEqual(times);
    });

    it('cannot be altered, even by the database owner', async () => {
      const entry = await t.owner.auditLog.findFirstOrThrow({
        where: { tenantId: business.tenantId },
      });
      await expect(
        t.owner.auditLog.update({ where: { id: entry.id }, data: { action: 'x.y' } }),
      ).rejects.toThrow();
      await expect(t.owner.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow();
    });
  });

  describe('platform administration', () => {
    let staff: Session;

    beforeAll(async () => {
      const email = uniqueEmail('staff');
      const signedUp = await signUp(t, email, 'Platform Staff');
      await t.owner.user.update({
        where: { id: signedUp.userId },
        data: { platformRole: 'PLATFORM_ADMIN' },
      });
      staff = await signIn(t, email);
    });

    it('lists businesses with owners and counts', async () => {
      const res = await t.http
        .get(`${API}/platform/tenants`)
        .query({ search: business.slug })
        .set(bearer(staff))
        .expect(200);
      const row = (res.body.data as { id: string }[]).find((r) => r.id === business.tenantId);
      expect(row).toMatchObject({ branchCount: 2, status: 'ACTIVE' });
    });

    it('suspends a business: its members lose access until reactivated', async () => {
      await t.http
        .post(`${API}/platform/tenants/${business.tenantId}/suspend`)
        .set(bearer(staff))
        .send({ reason: 'Unpaid invoice' })
        .expect(200);
      const blocked = await t.http.get(`${API}/branches`).set(bearer(owner)).expect(401);
      expect(blocked.body.error.details._reason).toEqual(['TENANT_ACCESS_ENDED']);

      await t.http
        .post(`${API}/platform/tenants/${business.tenantId}/reactivate`)
        .set(bearer(staff))
        .expect(200);
      owner = await switchTenant(t, await signIn(t, owner.email), business.tenantId);
      await t.http.get(`${API}/branches`).set(bearer(owner)).expect(200);

      const audit = await t.http.get(`${API}/audit-logs`).set(bearer(owner)).expect(200);
      expect(audit.body.data.map((e: { action: string }) => e.action)).toEqual(
        expect.arrayContaining(['tenant.suspended', 'tenant.reactivated']),
      );
    });

    it('is closed to business owners', async () => {
      await t.http.get(`${API}/platform/tenants`).set(bearer(owner)).expect(403);
    });
  });
});
