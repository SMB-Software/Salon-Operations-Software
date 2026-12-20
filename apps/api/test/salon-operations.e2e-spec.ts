/**
 * Phase 2 acceptance (docs/15-development-roadmap.md): a receptionist books a
 * multi-service appointment with two staff; overlapping bookings are rejected
 * by the database even under concurrent requests; the status flow, client
 * merge, rosters and permissions behave as documented. Requires the test
 * database (see test/setup-env.ts).
 */
import { addDays, localDate, zonedTimeToUtc } from '@salon/shared';
import {
  addMember,
  API,
  bearer,
  type Business,
  createBusiness,
  createTestApp,
  dbEnabled,
  type Session,
  signUp,
  type TestApp,
  uniqueEmail,
} from './support/harness.js';

const TZ = 'Asia/Colombo';
const ALL_WEEK = [1, 2, 3, 4, 5, 6, 7];

describe.skipIf(!dbEnabled)('salon operations (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let receptionist: Session;
  let beautician: Session;
  let accountant: Session;

  /** A day next week, so nothing is in the past. */
  const day = addDays(localDate(new Date(), TZ), 7);
  const at = (hh: number, mm = 0) => zonedTimeToUtc(day, hh * 60 + mm, TZ).toISOString();

  let haircut: { id: string };
  let colour: { id: string };
  let chair: { id: string };
  let nimal: { id: string };
  let kumari: { id: string };
  let ruwan: { id: string };
  let customerId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const created = await createBusiness(t, await signUp(t, uniqueEmail('ops-owner')), 'Ops Salon');
    owner = created.session;
    business = created.business;
    receptionist = await addMember(t, owner, 'receptionist', 'Sanduni Reception');
    beautician = await addMember(t, owner, 'beautician', 'Kumari Stylist');
    accountant = await addMember(t, owner, 'accountant', 'Ravi Accounts');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('branch schedule', () => {
    it('sets opening hours and a closure', async () => {
      const res = await t.http
        .put(`${API}/branches/${business.branchId}/hours`)
        .set(bearer(owner))
        .send({
          hours: ALL_WEEK.map((weekday) => ({ weekday, openMinute: 540, closeMinute: 1140 })),
        })
        .expect(200);
      expect(res.body.data.hours).toHaveLength(7);

      const closed = addDays(day, 1);
      await t.http
        .post(`${API}/branches/${business.branchId}/closures`)
        .set(bearer(owner))
        .send({ date: closed, reason: 'Poya day' })
        .expect(201);
      const again = await t.http
        .post(`${API}/branches/${business.branchId}/closures`)
        .set(bearer(owner))
        .send({ date: closed })
        .expect(409);
      expect(again.body.error.details._reason).toEqual(['CLOSURE_EXISTS']);

      const schedule = await t.http
        .get(`${API}/branches/${business.branchId}/schedule`)
        .set(bearer(receptionist))
        .expect(200);
      expect(schedule.body.data).toMatchObject({ timezone: TZ, closures: [{ date: closed }] });
    });

    it('refuses hours changes without settings.manage', async () => {
      await t.http
        .put(`${API}/branches/${business.branchId}/hours`)
        .set(bearer(receptionist))
        .send({ hours: [] })
        .expect(403);
    });
  });

  describe('clients', () => {
    it('creates a client with a normalised phone and finds them by any phone format', async () => {
      const res = await t.http
        .post(`${API}/customers`)
        .set(bearer(receptionist))
        .send({
          fullName: 'Amaya Perera',
          phone: '077 123 4567',
          consent: { sms: true, whatsapp: false, email: false },
        })
        .expect(201);
      expect(res.body.data).toMatchObject({ phone: '+94771234567', consent: { sms: true } });
      customerId = res.body.data.id;

      for (const search of ['0771234567', '+94 77 123', 'amaya']) {
        const found = await t.http
          .get(`${API}/customers`)
          .query({ search })
          .set(bearer(receptionist))
          .expect(200);
        expect(found.body.data.map((c: { id: string }) => c.id)).toContain(customerId);
      }
    });

    it('counts clients added since a moment (dashboard "new clients")', async () => {
      const count = async (createdFrom: string) =>
        (
          await t.http
            .get(`${API}/customers`)
            .query({ createdFrom, pageSize: 1 })
            .set(bearer(receptionist))
            .expect(200)
        ).body.meta.totalItems as number;
      expect(await count(new Date(Date.now() - 3_600_000).toISOString())).toBeGreaterThan(0);
      expect(await count(new Date(Date.now() + 3_600_000).toISOString())).toBe(0);
      await t.http
        .get(`${API}/customers`)
        .query({ createdFrom: 'last month' })
        .set(bearer(receptionist))
        .expect(400);
    });

    it('rejects an invalid phone number', async () => {
      const res = await t.http
        .post(`${API}/customers`)
        .set(bearer(receptionist))
        .send({ fullName: 'Bad Phone', phone: '12345' })
        .expect(400);
      expect(res.body.error.details.phone).toBeDefined();
    });

    it('adds and pins notes, and records consent changes in the audit log', async () => {
      await t.http
        .post(`${API}/customers/${customerId}/notes`)
        .set(bearer(receptionist))
        .send({ body: 'Prefers a quiet chair', pinned: true })
        .expect(201);
      const notes = await t.http
        .get(`${API}/customers/${customerId}/notes`)
        .set(bearer(receptionist))
        .expect(200);
      expect(notes.body.data[0]).toMatchObject({ body: 'Prefers a quiet chair', pinned: true });

      await t.http
        .patch(`${API}/customers/${customerId}`)
        .set(bearer(receptionist))
        .send({ consent: { sms: false, whatsapp: true, email: false } })
        .expect(200);
      const actions = await t.owner.auditLog.findMany({
        where: { tenantId: business.tenantId, entityId: customerId },
        select: { action: true },
      });
      expect(actions.map((a) => a.action)).toEqual(
        expect.arrayContaining(['customer.created', 'customer.consent-changed']),
      );
    });

    it('merges a duplicate into the client (merge needs customers.merge)', async () => {
      const dup = await t.http
        .post(`${API}/customers`)
        .set(bearer(receptionist))
        .send({ fullName: 'Amaya P.', email: 'amaya@example.com', allergies: 'Latex' })
        .expect(201);
      await t.http
        .post(`${API}/customers/${dup.body.data.id}/notes`)
        .set(bearer(receptionist))
        .send({ body: 'From the duplicate' })
        .expect(201);

      await t.http
        .post(`${API}/customers/${customerId}/merge`)
        .set(bearer(receptionist))
        .send({ sourceId: dup.body.data.id })
        .expect(403);
      const merged = await t.http
        .post(`${API}/customers/${customerId}/merge`)
        .set(bearer(owner))
        .send({ sourceId: dup.body.data.id })
        .expect(200);
      expect(merged.body.data).toMatchObject({
        fullName: 'Amaya Perera',
        email: 'amaya@example.com',
        allergies: 'Latex',
      });
      await t.http.get(`${API}/customers/${dup.body.data.id}`).set(bearer(owner)).expect(404);
      const notes = await t.http
        .get(`${API}/customers/${customerId}/notes`)
        .set(bearer(owner))
        .expect(200);
      expect(notes.body.data).toHaveLength(2);
    });
  });

  describe('catalogue', () => {
    it('creates resources, a category and services; front desk can only read', async () => {
      const res = await t.http
        .post(`${API}/resources`)
        .set(bearer(owner))
        .send({ branchId: business.branchId, name: 'Colour chair', type: 'CHAIR' })
        .expect(201);
      chair = res.body.data;

      const category = await t.http
        .post(`${API}/service-categories`)
        .set(bearer(owner))
        .send({ name: 'Hair' })
        .expect(201);
      const taken = await t.http
        .post(`${API}/service-categories`)
        .set(bearer(owner))
        .send({ name: 'hair' })
        .expect(409);
      expect(taken.body.error.details._reason).toEqual(['CATEGORY_NAME_TAKEN']);

      haircut = (
        await t.http
          .post(`${API}/services`)
          .set(bearer(owner))
          .send({
            name: 'Haircut',
            categoryId: category.body.data.id,
            durationMinutes: 30,
            price: '1500.00',
          })
          .expect(201)
      ).body.data;
      colour = (
        await t.http
          .post(`${API}/services`)
          .set(bearer(owner))
          .send({
            name: 'Colour',
            categoryId: category.body.data.id,
            durationMinutes: 60,
            price: '6000.00',
            branchPrices: [{ branchId: business.branchId, price: '6500.00', durationMinutes: 75 }],
            resourceIds: [chair.id],
          })
          .expect(201)
      ).body.data;

      await t.http
        .post(`${API}/services`)
        .set(bearer(receptionist))
        .send({ name: 'Nope', durationMinutes: 30, price: '1.00' })
        .expect(403);

      const bookable = await t.http
        .get(`${API}/services/bookable/${business.branchId}`)
        .set(bearer(receptionist))
        .expect(200);
      expect(bookable.body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: colour.id, price: '6500.00', durationMinutes: 75 }),
        ]),
      );
    });
  });

  describe('staff and rosters', () => {
    it('creates staff, links a login, and sets weekly shifts', async () => {
      nimal = (
        await t.http
          .post(`${API}/employees`)
          .set(bearer(owner))
          .send({ fullName: 'Nimal Barber', branchId: business.branchId, serviceIds: [haircut.id] })
          .expect(201)
      ).body.data;
      kumari = (
        await t.http
          .post(`${API}/employees`)
          .set(bearer(owner))
          .send({
            fullName: 'Kumari Stylist',
            branchId: business.branchId,
            userId: beautician.userId,
          })
          .expect(201)
      ).body.data;

      const linked = await t.http
        .post(`${API}/employees`)
        .set(bearer(owner))
        .send({ fullName: 'Duplicate', branchId: business.branchId, userId: beautician.userId })
        .expect(409);
      expect(linked.body.error.details._reason).toEqual(['LOGIN_ALREADY_LINKED']);

      ruwan = (
        await t.http
          .post(`${API}/employees`)
          .set(bearer(owner))
          .send({ fullName: 'Ruwan Allrounder', branchId: business.branchId })
          .expect(201)
      ).body.data;

      for (const employee of [nimal, kumari, ruwan]) {
        await t.http
          .put(`${API}/employees/${employee.id}/schedule`)
          .set(bearer(owner))
          .send({
            shifts: ALL_WEEK.map((weekday) => ({
              weekday,
              branchId: business.branchId,
              startMinute: 540,
              endMinute: 1080,
            })),
          })
          .expect(200);
      }

      const overlapping = await t.http
        .put(`${API}/employees/${nimal.id}/schedule`)
        .set(bearer(owner))
        .send({
          shifts: [
            { weekday: 1, branchId: business.branchId, startMinute: 540, endMinute: 720 },
            { weekday: 1, branchId: business.branchId, startMinute: 700, endMinute: 900 },
          ],
        })
        .expect(422);
      expect(overlapping.body.error.details._reason).toEqual(['OVERLAPPING_SHIFTS']);
    });

    it('shows the roster with leave and the closure', async () => {
      const leaveDay = addDays(day, 2);
      await t.http
        .post(`${API}/employees/${nimal.id}/leaves`)
        .set(bearer(owner))
        .send({
          type: 'ANNUAL',
          startsAt: zonedTimeToUtc(leaveDay, 0, TZ).toISOString(),
          endsAt: zonedTimeToUtc(addDays(leaveDay, 1), 0, TZ).toISOString(),
        })
        .expect(201);

      const roster = await t.http
        .get(`${API}/rosters`)
        .query({ branchId: business.branchId, from: day, to: addDays(day, 2) })
        .set(bearer(receptionist))
        .expect(200);
      const entry = roster.body.data.find(
        (r: { employee: { id: string } }) => r.employee.id === nimal.id,
      );
      expect(entry.days.map((d: { onLeave: boolean }) => d.onLeave)).toEqual([false, false, true]);
      expect(entry.days[0].working).toEqual([{ startsAt: at(9), endsAt: at(18) }]);
    });

    it('clocks staff in and out once', async () => {
      await t.http
        .post(`${API}/attendance/clock-in`)
        .set(bearer(receptionist))
        .send({ employeeId: kumari.id, branchId: business.branchId })
        .expect(201);
      const twice = await t.http
        .post(`${API}/attendance/clock-in`)
        .set(bearer(receptionist))
        .send({ employeeId: kumari.id, branchId: business.branchId })
        .expect(409);
      expect(twice.body.error.details._reason).toEqual(['ALREADY_CLOCKED_IN']);
      await t.http
        .post(`${API}/attendance/clock-out`)
        .set(bearer(receptionist))
        .send({ employeeId: kumari.id })
        .expect(200);
    });
  });

  describe('booking', () => {
    let appointment: { id: string; updatedAt: string; lines: { id: string }[] };

    it('finds back-to-back availability for two services with two staff', async () => {
      const res = await t.http
        .post(`${API}/appointments/availability`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          date: day,
          items: [
            { serviceId: haircut.id, employeeId: nimal.id },
            { serviceId: colour.id, employeeId: kumari.id },
          ],
        })
        .expect(200);
      expect(res.body.data[0]).toMatchObject({
        startsAt: at(9),
        endsAt: at(10, 45),
        items: [
          { serviceId: haircut.id, employeeId: nimal.id, startsAt: at(9), endsAt: at(9, 30) },
          { employeeId: kumari.id, resourceId: chair.id, startsAt: at(9, 30), endsAt: at(10, 45) },
        ],
      });
    });

    it('books a multi-service appointment with two staff (receptionist)', async () => {
      const res = await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          customerId,
          items: [
            { serviceId: haircut.id, employeeId: nimal.id, startsAt: at(10) },
            {
              serviceId: colour.id,
              employeeId: kumari.id,
              resourceId: chair.id,
              startsAt: at(10, 30),
            },
          ],
        })
        .expect(201);
      appointment = res.body.data;
      expect(res.body.data).toMatchObject({
        status: 'BOOKED',
        startsAt: at(10),
        endsAt: at(11, 45),
        total: '8000.00',
        customer: { id: customerId },
      });
      expect(res.body.data.lines).toHaveLength(2);
    });

    it('rejects an overlapping booking for the same person (409 SLOT_TAKEN)', async () => {
      const res = await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          guestName: 'Clash',
          items: [{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(10, 15) }],
        })
        .expect(409);
      expect(res.body.error.details._reason).toEqual(['SLOT_TAKEN']);
    });

    it('rejects a booking that needs a taken resource (409 RESOURCE_TAKEN)', async () => {
      const res = await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          guestName: 'Chair clash',
          items: [
            { serviceId: colour.id, employeeId: ruwan.id, resourceId: chair.id, startsAt: at(11) },
          ],
        })
        .expect(409);
      expect(res.body.error.details._reason).toEqual(['RESOURCE_TAKEN']);
    });

    it('enforces opening hours, closures, qualifications and a client or guest', async () => {
      const book = (items: object[], extra: object = { guestName: 'Walk' }) =>
        t.http
          .post(`${API}/appointments`)
          .set(bearer(receptionist))
          .send({ branchId: business.branchId, ...extra, items });
      const reason = (r: { body: { error: { details: { _reason: string[] } } } }) =>
        r.body.error.details._reason[0];

      expect(
        reason(
          await book([{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(19) }]).expect(
            422,
          ),
        ),
      ).toBe('OUTSIDE_BUSINESS_HOURS');
      const closed = zonedTimeToUtc(addDays(day, 1), 600, TZ).toISOString();
      expect(
        reason(
          await book([{ serviceId: haircut.id, employeeId: nimal.id, startsAt: closed }]).expect(
            422,
          ),
        ),
      ).toBe('BRANCH_CLOSED');
      expect(
        reason(
          await book([
            { serviceId: haircut.id, employeeId: nimal.id, startsAt: at(18, 15) },
          ]).expect(422),
        ),
      ).toBe('EMPLOYEE_NOT_WORKING');
      expect(
        reason(
          await book([{ serviceId: colour.id, employeeId: nimal.id, startsAt: at(14) }]).expect(
            422,
          ),
        ),
      ).toBe('EMPLOYEE_NOT_QUALIFIED');
      expect(
        reason(
          await book(
            [{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(14) }],
            {},
          ).expect(422),
        ),
      ).toBe('CUSTOMER_REQUIRED');
    });

    it('lets exactly one of several concurrent bookings for the same slot through', async () => {
      const attempts = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          t.http
            .post(`${API}/appointments`)
            .set(bearer(receptionist))
            .send({
              branchId: business.branchId,
              guestName: `Racer ${i}`,
              items: [{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(15) }],
            }),
        ),
      );
      const statuses = attempts.map((r) => r.status).sort();
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(7);

      const booked = await t.owner.appointmentLine.count({
        where: {
          tenantId: business.tenantId,
          employeeId: nimal.id,
          startsAt: new Date(at(15)),
          blocksTime: true,
        },
      });
      expect(booked).toBe(1);
    });

    it('reschedules one line (calendar drag) and rejects a stale version', async () => {
      const moved = await t.http
        .post(`${API}/appointments/${appointment.id}/reschedule`)
        .set(bearer(receptionist))
        .send({ expectedUpdatedAt: appointment.updatedAt, startsAt: at(12) })
        .expect(200);
      expect(moved.body.data).toMatchObject({ startsAt: at(12), endsAt: at(13, 45) });

      const stale = await t.http
        .post(`${API}/appointments/${appointment.id}/reschedule`)
        .set(bearer(receptionist))
        .send({ expectedUpdatedAt: appointment.updatedAt, startsAt: at(13) })
        .expect(409);
      expect(stale.body.error.details._reason).toEqual(['STALE_APPOINTMENT']);
      appointment = moved.body.data;

      // The old time is free again.
      await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          guestName: 'Freed slot',
          items: [{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(10) }],
        })
        .expect(201);
    });

    it('walks through the status flow and records history', async () => {
      for (const step of ['confirm', 'check-in', 'start', 'complete']) {
        await t.http
          .post(`${API}/appointments/${appointment.id}/${step}`)
          .set(bearer(receptionist))
          .expect(200);
      }
      const cancel = await t.http
        .post(`${API}/appointments/${appointment.id}/cancel`)
        .set(bearer(receptionist))
        .send({ reason: 'too late' })
        .expect(409);
      expect(cancel.body.error.details._reason).toEqual(['INVALID_TRANSITION']);

      const history = await t.http
        .get(`${API}/appointments/${appointment.id}/history`)
        .set(bearer(receptionist))
        .expect(200);
      expect(history.body.data.map((h: { toStatus: string }) => h.toStatus)).toEqual([
        'BOOKED',
        'CONFIRMED',
        'CHECKED_IN',
        'IN_SERVICE',
        'COMPLETED',
      ]);
    });

    it('cancels an appointment and frees its time; a future no-show is refused', async () => {
      const res = await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          guestName: 'Cancel me',
          items: [{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(16) }],
        })
        .expect(201);
      const noShow = await t.http
        .post(`${API}/appointments/${res.body.data.id}/no-show`)
        .set(bearer(receptionist))
        .expect(422);
      expect(noShow.body.error.details._reason).toEqual(['NOT_STARTED_YET']);
      await t.http
        .post(`${API}/appointments/${res.body.data.id}/cancel`)
        .set(bearer(receptionist))
        .send({ reason: 'Client called' })
        .expect(200);
      await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          guestName: 'Rebook',
          items: [{ serviceId: haircut.id, employeeId: nimal.id, startsAt: at(16) }],
        })
        .expect(201);
    });

    it('books a walk-in as checked in', async () => {
      const res = await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          source: 'WALK_IN',
          guestName: 'Walk-in',
          items: [{ serviceId: haircut.id, employeeId: kumari.id, startsAt: at(17) }],
        })
        .expect(201);
      expect(res.body.data).toMatchObject({ status: 'CHECKED_IN', source: 'WALK_IN' });
    });

    it('returns calendar data and client visit stats', async () => {
      const calendar = await t.http
        .get(`${API}/appointments/calendar`)
        .query({ branchId: business.branchId, from: day, to: day })
        .set(bearer(receptionist))
        .expect(200);
      expect(calendar.body.data.timezone).toBe(TZ);
      expect(calendar.body.data.employees.map((e: { id: string }) => e.id)).toEqual(
        expect.arrayContaining([nimal.id, kumari.id]),
      );
      expect(calendar.body.data.appointments.length).toBeGreaterThanOrEqual(5);

      const stats = await t.http
        .get(`${API}/customers/${customerId}/visit-stats`)
        .set(bearer(receptionist))
        .expect(200);
      expect(stats.body.data).toMatchObject({ visits: 1, noShows: 0 });
    });

    it('writes appointment audit entries', async () => {
      const actions = await t.owner.auditLog.findMany({
        where: { tenantId: business.tenantId, entityId: appointment.id },
        select: { action: true },
      });
      expect(actions.map((a) => a.action)).toEqual(
        expect.arrayContaining([
          'appointment.booked',
          'appointment.rescheduled',
          'appointment.status-changed',
        ]),
      );
    });
  });

  describe('permissions', () => {
    it('shows a beautician only appointments they work on, and no booking', async () => {
      const list = await t.http.get(`${API}/appointments`).set(bearer(beautician)).expect(200);
      const ids = new Set<string>(
        list.body.data.flatMap((a: { lines: { employeeId: string }[] }) =>
          a.lines.map((l) => l.employeeId),
        ),
      );
      expect(list.body.data.length).toBeGreaterThan(0);
      expect(ids.has(kumari.id)).toBe(true);
      for (const a of list.body.data as { lines: { employeeId: string }[] }[]) {
        expect(a.lines.some((l) => l.employeeId === kumari.id)).toBe(true);
      }
      await t.http
        .post(`${API}/appointments`)
        .set(bearer(beautician))
        .send({ branchId: business.branchId, guestName: 'x', items: [] })
        .expect(403);
      await t.http.get(`${API}/customers`).set(bearer(beautician)).expect(403);
    });

    it('lets the accountant read but not change', async () => {
      await t.http.get(`${API}/appointments`).set(bearer(accountant)).expect(200);
      await t.http.get(`${API}/customers`).set(bearer(accountant)).expect(200);
      await t.http
        .post(`${API}/customers`)
        .set(bearer(accountant))
        .send({ fullName: 'Nope' })
        .expect(403);
    });

    it('requires a session', async () => {
      await t.http.get(`${API}/customers`).expect(401);
      await t.http.get(`${API}/appointments/calendar`).expect(401);
    });

    it('hides everything from another business', async () => {
      const other = await createBusiness(
        t,
        await signUp(t, uniqueEmail('ops-other')),
        'Other Salon',
        'OTH',
      );
      await t.http.get(`${API}/customers/${customerId}`).set(bearer(other.session)).expect(404);
      await t.http.get(`${API}/employees/${nimal.id}`).set(bearer(other.session)).expect(404);
      await t.http.get(`${API}/services/${haircut.id}`).set(bearer(other.session)).expect(404);
      const list = await t.http.get(`${API}/appointments`).set(bearer(other.session)).expect(200);
      expect(list.body.data).toEqual([]);
    });
  });
});
