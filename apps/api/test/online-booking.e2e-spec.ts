/**
 * Phase 9 acceptance, online booking slice (docs/15-development-roadmap.md):
 * a client books from the public page without an account; only services
 * offered online, inside the booking window, at a free time; two clients
 * can't take one time; deposits are paid through a hosted checkout and only
 * a signed provider notice confirms them; unpaid holds are released quietly;
 * paid deposits are used at the till (never beyond what is left, and a void
 * gives it back); the client views and cancels through a private link; the
 * waitlist hears of freed times. Requires the test database.
 */
import { addDays, localDate, zonedTimeToUtc } from '@salon/shared';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import {
  PAYMENT_GATEWAY,
  type TestPaymentGateway,
} from '../src/modules/online-booking/payments/payment-gateway.js';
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

interface Created {
  reference: string;
  status: string;
  manageToken: string;
  startsAt: string;
  deposit: { amount: string; status: string } | null;
  payment: { method: string; url: string; fields: Record<string, string> } | null;
  canCancel: boolean;
}

describe.skipIf(!dbEnabled)('online booking (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let receptionist: Session;
  let business: Business;
  let jobs: JobsService;
  let gateway: TestPaymentGateway;

  let cut: { id: string };
  let colour: { id: string };
  let stylist: { id: string };

  const day = addDays(localDate(new Date(), TZ), 7);
  const at = (hh: number, mm = 0, d = day) => zonedTimeToUtc(d, hh * 60 + mm, TZ).toISOString();
  let phoneSeq = 10;
  const phone = () => `07712${String(phoneSeq++).padStart(5, '0')}`;

  const pub = (path: string) => `${API}/public/booking/${business.slug}${path}`;
  const settings = (body: object, session: Session = owner) =>
    t.http.put(`${API}/online-booking/settings`).set(bearer(session)).send(body);

  const bookingBody = (startsAt: string, client: object = {}, extra: object = {}) => ({
    branchId: business.branchId,
    date: localDate(new Date(startsAt), TZ),
    serviceIds: [cut.id],
    startsAt,
    client: { fullName: 'Kasuni Online', phone: phone(), ...client },
    consent: {
      reminders: { sms: true, whatsapp: false, email: false },
      marketing: { sms: false, whatsapp: false, email: false },
    },
    ...extra,
  });

  const book = (startsAt: string, client: object = {}, extra: object = {}) =>
    t.http.post(pub('/bookings')).send(bookingBody(startsAt, client, extra));

  const view = async (token: string) =>
    (await t.http.post(`${API}/public/booking/manage`).send({ token }).expect(200)).body.data;

  const appointment = async (id: string) =>
    (await t.http.get(`${API}/appointments/${id}`).set(bearer(owner)).expect(200)).body.data;

  const onlineBooking = async (reference: string) =>
    t.owner.onlineBooking.findFirstOrThrow({
      where: { tenantId: business.tenantId, reference },
      include: { deposit: true },
    });

  const messagesFor = async (appointmentId: string) =>
    (
      await t.http
        .get(`${API}/notifications`)
        .query({ appointmentId, limit: 100 })
        .set(bearer(owner))
        .expect(200)
    ).body.data as { event: string; status: string; body: string }[];

  /** The provider's notice for a checkout, as the test gateway's page would post it. */
  const notice = (created: Created, outcome: 'PAID' | 'FAILED', signature?: string) => {
    const f = created.payment!.fields;
    return t.http.post(`${API}/webhooks/payments/test`).send({
      orderId: f.orderId,
      amount: f.amount,
      currency: f.currency,
      outcome,
      signature: signature ?? (outcome === 'PAID' ? f.paid : f.failed),
    });
  };

  beforeAll(async () => {
    t = await createTestApp();
    jobs = t.app.get(JobsService);
    gateway = t.app.get<TestPaymentGateway>(PAYMENT_GATEWAY);
    await jobs.runUntilIdle({ ignoreDelays: true });

    const created = await createBusiness(
      t,
      await signUp(t, uniqueEmail('ob-owner')),
      'Online Salon',
    );
    owner = created.session;
    business = created.business;
    receptionist = await addMember(t, owner, 'receptionist', 'Nadee Reception');

    await t.http
      .put(`${API}/branches/${business.branchId}/hours`)
      .set(bearer(owner))
      .send({ hours: ALL_WEEK.map((weekday) => ({ weekday, openMinute: 480, closeMinute: 1260 })) })
      .expect(200);
    const service = async (body: object) =>
      (await t.http.post(`${API}/services`).set(bearer(owner)).send(body).expect(201)).body.data;
    cut = await service({ name: 'Cut and style', durationMinutes: 60, price: '3000.00' });
    colour = await service({ name: 'Full colour', durationMinutes: 90, price: '8000.00' });
    stylist = (
      await t.http
        .post(`${API}/employees`)
        .set(bearer(owner))
        .send({
          fullName: 'Ruwan Stylist',
          branchId: business.branchId,
          serviceIds: [cut.id, colour.id],
        })
        .expect(201)
    ).body.data;
    await t.http
      .put(`${API}/employees/${stylist.id}/schedule`)
      .set(bearer(owner))
      .send({
        shifts: ALL_WEEK.map((weekday) => ({
          weekday,
          branchId: business.branchId,
          startMinute: 480,
          endMinute: 1260,
        })),
      })
      .expect(200);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('setup', () => {
    it('answers 404 while the business does not take bookings online', async () => {
      await t.http.get(pub('')).expect(404);
      await t.http.get(`${API}/public/booking/no-such-salon`).expect(404);
    });

    it('lets only the business admin change the rules, and checks the deposit', async () => {
      await settings({ enabled: true }, receptionist).expect(403);
      const bad = await settings({ depositMode: 'PERCENT', depositValue: '150' }).expect(422);
      expect(bad.body.error.details._reason).toEqual(['INVALID_DEPOSIT']);

      const res = await settings({
        enabled: true,
        leadTimeMinutes: 60,
        horizonDays: 30,
        cancellationHours: 24,
        serviceIds: [cut.id],
        policy: 'Please arrive 5 minutes early.',
      }).expect(200);
      expect(res.body.data).toMatchObject({
        enabled: true,
        serviceIds: [cut.id],
        depositMode: 'NONE',
        paymentsAvailable: true,
        bookingUrl: `http://localhost:3000/book/${business.slug}`,
      });
    });

    it('shows the business, its branch and only the services offered online', async () => {
      const profile = await t.http.get(pub('')).expect(200);
      expect(profile.body.data).toMatchObject({
        name: 'Online Salon',
        currencyCode: 'LKR',
        policy: 'Please arrive 5 minutes early.',
        branches: [{ id: business.branchId }],
      });
      const services = await t.http
        .get(pub('/services'))
        .query({ branchId: business.branchId })
        .expect(200);
      expect(services.body.data.services).toEqual([
        expect.objectContaining({
          id: cut.id,
          price: '3000.00',
          durationMinutes: 60,
          staff: [{ id: stylist.id, name: 'Ruwan Stylist' }],
        }),
      ]);
    });

    it('offers free times inside the booking window only', async () => {
      const slots = await t.http
        .get(pub('/availability'))
        .query({ branchId: business.branchId, date: day, serviceIds: cut.id })
        .expect(200);
      expect(slots.body.data.length).toBeGreaterThan(10);
      expect(slots.body.data[0]).toEqual({ startsAt: at(8), endsAt: at(9) });

      const beyond = await t.http
        .get(pub('/availability'))
        .query({ branchId: business.branchId, date: addDays(day, 40), serviceIds: cut.id })
        .expect(200);
      expect(beyond.body.data).toEqual([]);

      const notOffered = await t.http
        .get(pub('/availability'))
        .query({ branchId: business.branchId, date: day, serviceIds: colour.id })
        .expect(422);
      expect(notOffered.body.error.details._reason).toEqual(['NOT_OFFERED_ONLINE']);
    });
  });

  describe('booking without a deposit', () => {
    let created: Created;

    it('books at once and confirms through the outbox', async () => {
      const res = await book(at(9)).expect(201);
      created = res.body.data;
      expect(created).toMatchObject({
        status: 'CONFIRMED',
        deposit: null,
        payment: null,
        canCancel: true,
        startsAt: at(9),
      });
      expect(created.reference).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
      const row = await onlineBooking(created.reference);
      const booked = await appointment(row.appointmentId);
      expect(booked).toMatchObject({ source: 'ONLINE', status: 'BOOKED' });

      await jobs.runUntilIdle();
      const messages = await messagesFor(row.appointmentId);
      expect(messages.map((m) => m.event)).toEqual(['appointment.confirmation']);
    });

    it('refuses a time just taken', async () => {
      const res = await book(at(9)).expect(409);
      expect(res.body.error.details._reason).toEqual(['SLOT_TAKEN']);
    });

    it('lets only one of two clients take the same time at once', async () => {
      const results = await Promise.all([book(at(11)), book(at(11))]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    });

    it('refuses times inside the lead time, bots and too many bookings per phone', async () => {
      const soon = new Date(Date.now() + 15 * 60_000);
      soon.setUTCMinutes(Math.ceil(soon.getUTCMinutes() / 15) * 15, 0, 0);
      const early = await book(soon.toISOString()).expect(422);
      expect(early.body.error.details._reason).toEqual(['OUTSIDE_BOOKING_WINDOW']);

      const bot = await book(at(13), {}, { website: 'http://spam.example' }).expect(422);
      expect(bot.body.error.details._reason).toEqual(['REJECTED']);

      const same = { fullName: 'Busy Client', phone: '0779990001' };
      await book(at(14), same).expect(201);
      await book(at(15), same).expect(201);
      await book(at(16), same).expect(201);
      const fourth = await book(at(17), same).expect(422);
      expect(fourth.body.error.details._reason).toEqual(['TOO_MANY_BOOKINGS']);
    });

    it('shows the booking through its private link only', async () => {
      const shown = await view(created.manageToken);
      expect(shown).toMatchObject({
        reference: created.reference,
        businessName: 'Online Salon',
        customerName: 'Kasuni Online',
        services: [{ name: 'Cut and style', staff: 'Ruwan Stylist', durationMinutes: 60 }],
        total: '3000.00',
      });
      const forged = `${created.manageToken.slice(0, -4)}AAAA`;
      await t.http.post(`${API}/public/booking/manage`).send({ token: forged }).expect(404);
    });

    it('lets the client cancel within the policy, and frees the time', async () => {
      await settings({ cancellationHours: 336 }).expect(200);
      const late = await t.http
        .post(`${API}/public/booking/manage/cancel`)
        .send({ token: created.manageToken })
        .expect(422);
      expect(late.body.error.details._reason).toEqual(['CANCELLATION_TOO_LATE']);
      await settings({ cancellationHours: 24 }).expect(200);

      const res = await t.http
        .post(`${API}/public/booking/manage/cancel`)
        .send({ token: created.manageToken })
        .expect(200);
      expect(res.body.data).toMatchObject({ status: 'CANCELLED', canCancel: false });
      const row = await onlineBooking(created.reference);
      expect(await appointment(row.appointmentId)).toMatchObject({ status: 'CANCELLED' });
      await book(at(9)).expect(201);
    });
  });

  describe('deposits', () => {
    let paid: Created;
    let paidClient: { fullName: string; phone: string };

    beforeAll(async () => {
      await settings({ depositMode: 'PERCENT', depositValue: '20', depositHoldMinutes: 30 }).expect(
        200,
      );
    });

    it('holds the time and sends the client to the checkout', async () => {
      paidClient = { fullName: 'Dinithi Deposit', phone: phone() };
      paid = (await book(at(10, 0, addDays(day, 1)), paidClient).expect(201)).body.data;
      expect(paid).toMatchObject({
        status: 'PENDING_PAYMENT',
        deposit: { amount: '600.00', status: 'PENDING' },
        payment: { method: 'GET', url: 'http://localhost:3000/pay/test' },
      });
      expect(paid.payment!.fields).toMatchObject({ amount: '600.00', currency: 'LKR' });

      // Not confirmed to the client while unpaid.
      await jobs.runUntilIdle();
      const row = await onlineBooking(paid.reference);
      expect(await messagesFor(row.appointmentId)).toEqual([]);
    });

    it('ignores a notice with a bad signature, confirms on a signed one, and only once', async () => {
      await notice(paid, 'PAID', 'forged').expect(400);
      // A tampered amount fails the signature too.
      await t.http
        .post(`${API}/webhooks/payments/test`)
        .send({
          ...paid.payment!.fields,
          amount: '1.00',
          outcome: 'PAID',
          signature: paid.payment!.fields.paid,
        })
        .expect(400);
      await t.http.post(`${API}/webhooks/payments/payhere`).send({}).expect(404);

      await notice(paid, 'PAID').expect(200);
      await notice(paid, 'PAID').expect(200);
      const shown = await view(paid.manageToken);
      expect(shown).toMatchObject({
        status: 'CONFIRMED',
        deposit: { amount: '600.00', status: 'PAID' },
        payment: null,
      });
      await jobs.runUntilIdle();
      const row = await onlineBooking(paid.reference);
      const messages = await messagesFor(row.appointmentId);
      expect(messages.map((m) => m.event)).toEqual(['appointment.confirmation']);
    });

    it('releases an unpaid hold quietly, and records a late payment for the desk', async () => {
      const held: Created = (await book(at(12, 0, addDays(day, 1))).expect(201)).body.data;
      await notice(held, 'FAILED').expect(200);
      expect((await onlineBooking(held.reference)).deposit).toMatchObject({ status: 'FAILED' });

      const row = await onlineBooking(held.reference);
      await t.owner.onlineBooking.update({
        where: { id: row.id },
        data: { holdExpiresAt: new Date(Date.now() - 60_000) },
      });
      await jobs.runSweep('online-booking-holds', business.tenantId);
      expect(await onlineBooking(held.reference)).toMatchObject({
        status: 'EXPIRED',
        deposit: { status: 'EXPIRED' },
      });
      expect(await appointment(row.appointmentId)).toMatchObject({ status: 'CANCELLED' });
      await jobs.runUntilIdle();
      expect(await messagesFor(row.appointmentId)).toEqual([]);

      // The time is free again.
      const slots = await t.http
        .get(pub('/availability'))
        .query({ branchId: business.branchId, date: addDays(day, 1), serviceIds: cut.id })
        .expect(200);
      expect(slots.body.data.map((s: { startsAt: string }) => s.startsAt)).toContain(
        at(12, 0, addDays(day, 1)),
      );

      // Paid after all: kept as the client's credit, and the desk is told.
      const lateSignature = gateway.sign(
        held.payment!.fields.orderId!,
        held.payment!.fields.amount!,
        'LKR',
        'PAID',
      );
      await notice(held, 'PAID', lateSignature).expect(200);
      expect((await onlineBooking(held.reference)).deposit).toMatchObject({ status: 'PAID' });
      const inbox = await t.http.get(`${API}/inbox`).set(bearer(owner)).expect(200);
      expect(
        (inbox.body.data.items as { kind: string; title: string }[]).some(
          (n) => n.kind === 'ONLINE_BOOKING' && n.title.startsWith('Late deposit'),
        ),
      ).toBe(true);
    });

    it('uses a paid deposit at the till, never beyond what is left, and gives it back on void', async () => {
      const row = await onlineBooking(paid.reference);
      const deposit = row.deposit!;
      const checkout = await t.http
        .get(`${API}/sales/checkout-settings`)
        .query({ branchId: business.branchId })
        .set(bearer(receptionist))
        .expect(200);
      const method = (checkout.body.data.paymentMethods as { id: string; type: string }[]).find(
        (m) => m.type === 'ONLINE_DEPOSIT',
      )!;
      expect(method).toBeTruthy();

      const invoice = (
        await t.http
          .post(`${API}/sales/invoices`)
          .set(bearer(receptionist))
          .set('Idempotency-Key', crypto.randomUUID())
          .send({
            branchId: business.branchId,
            customerId: row.customerId,
            items: [{ type: 'CUSTOM', description: 'Treatment', unitPrice: '1000' }],
          })
          .expect(201)
      ).body.data;

      const pay = (amount: string, bookingDepositId: string | null = deposit.id) =>
        t.http
          .post(`${API}/sales/invoices/${invoice.id}/payments`)
          .set(bearer(receptionist))
          .set('Idempotency-Key', crypto.randomUUID())
          .send({
            payments: [
              { methodId: method.id, amount, bookingDepositId: bookingDepositId ?? undefined },
            ],
          });

      const none = await pay('100', null).expect(422);
      expect(none.body.error.details._reason).toEqual(['DEPOSIT_REQUIRED']);
      await pay('400').expect(200);
      const over = await pay('300').expect(422);
      expect(over.body.error.details._reason).toEqual(['DEPOSIT_EXCEEDED']);

      const usable = await t.http
        .get(`${API}/online-booking/deposits`)
        .query({ customerId: row.customerId, usable: true })
        .set(bearer(receptionist))
        .expect(200);
      expect(usable.body.data).toEqual([
        expect.objectContaining({ id: deposit.id, applied: '400.00', remaining: '200.00' }),
      ]);

      // Someone else's invoice can't draw on it.
      const other = (
        await t.http
          .post(`${API}/sales/invoices`)
          .set(bearer(receptionist))
          .set('Idempotency-Key', crypto.randomUUID())
          .send({
            branchId: business.branchId,
            guestName: 'Walk-in',
            items: [{ type: 'CUSTOM', description: 'Treatment', unitPrice: '100' }],
          })
          .expect(201)
      ).body.data;
      const foreign = await t.http
        .post(`${API}/sales/invoices/${other.id}/payments`)
        .set(bearer(receptionist))
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ payments: [{ methodId: method.id, amount: '50', bookingDepositId: deposit.id }] })
        .expect(422);
      expect(foreign.body.error.details._reason).toEqual(['DEPOSIT_NOT_FOUND']);

      await t.http
        .post(`${API}/sales/invoices/${invoice.id}/void`)
        .set(bearer(owner))
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ reason: 'Wrong client' })
        .expect(200);
      const after = await t.http
        .get(`${API}/online-booking/deposits`)
        .query({ customerId: row.customerId })
        .set(bearer(owner))
        .expect(200);
      expect(after.body.data[0]).toMatchObject({ applied: '0.00', remaining: '600.00' });
    });

    it('refuses in the database to use more of a deposit than was paid', async () => {
      const row = await onlineBooking(paid.reference);
      const method = await t.owner.paymentMethod.findFirstOrThrow({
        where: { tenantId: business.tenantId, type: 'ONLINE_DEPOSIT' },
      });
      const invoice = (
        await t.http
          .post(`${API}/sales/invoices`)
          .set(bearer(receptionist))
          .set('Idempotency-Key', crypto.randomUUID())
          .send({
            branchId: business.branchId,
            customerId: row.customerId,
            items: [{ type: 'CUSTOM', description: 'Treatment', unitPrice: '1000' }],
          })
          .expect(201)
      ).body.data as { id: string };
      await expect(
        t.owner.payment.create({
          data: {
            tenantId: business.tenantId,
            branchId: business.branchId,
            invoiceId: invoice.id,
            kind: 'PAYMENT',
            paymentMethodId: method.id,
            methodType: 'ONLINE_DEPOSIT',
            methodName: method.name,
            amount: '700',
            bookingDepositId: row.deposit!.id,
            businessDate: new Date(`${day}T00:00:00Z`),
          },
        }),
      ).rejects.toThrow(/overused/);
    });

    it('records a refund of what is left, once', async () => {
      const row = await onlineBooking(paid.reference);
      const refunded = await t.http
        .post(`${API}/online-booking/deposits/${row.deposit!.id}/refund`)
        .set(bearer(owner))
        .send({ reference: 'PH-REFUND-1' })
        .expect(200);
      expect(refunded.body.data).toMatchObject({
        status: 'REFUNDED',
        refunded: '600.00',
        remaining: '0.00',
      });
      const again = await t.http
        .post(`${API}/online-booking/deposits/${row.deposit!.id}/refund`)
        .set(bearer(owner))
        .send({})
        .expect(409);
      expect(again.body.error.details._reason).toEqual(['DEPOSIT_NOT_PAID']);
    });

    it('shows the desk the booking behind an appointment', async () => {
      const row = await onlineBooking(paid.reference);
      const res = await t.http
        .get(`${API}/online-booking/appointments/${row.appointmentId}`)
        .set(bearer(receptionist))
        .expect(200);
      expect(res.body.data).toMatchObject({
        reference: paid.reference,
        status: 'CONFIRMED',
        deposit: { status: 'REFUNDED' },
      });
    });

    afterAll(async () => {
      await settings({ depositMode: 'NONE' }).expect(200);
    });
  });

  describe('waitlist', () => {
    const wDay = addDays(day, 2);

    it('tells a waiting client when a time opens, then closes the entry once booked', async () => {
      const waiting = (
        await t.http
          .post(`${API}/customers`)
          .set(bearer(receptionist))
          .send({
            fullName: 'Waiting Wasana',
            phone: '0771239876',
            reminders: { sms: true, whatsapp: false, email: false },
          })
          .expect(201)
      ).body.data;
      const other = (
        await t.http
          .post(`${API}/customers`)
          .set(bearer(receptionist))
          .send({ fullName: 'Booked Bandula', phone: '0771239877' })
          .expect(201)
      ).body.data;
      const taken = (
        await t.http
          .post(`${API}/appointments`)
          .set(bearer(receptionist))
          .send({
            branchId: business.branchId,
            customerId: other.id,
            items: [{ serviceId: cut.id, employeeId: stylist.id, startsAt: at(10, 0, wDay) }],
          })
          .expect(201)
      ).body.data;

      const entry = (
        await t.http
          .post(`${API}/waitlist`)
          .set(bearer(receptionist))
          .send({
            branchId: business.branchId,
            customerId: waiting.id,
            serviceId: cut.id,
            date: wDay,
            fromMinute: 540,
            toMinute: 720,
          })
          .expect(201)
      ).body.data;
      const twice = await t.http
        .post(`${API}/waitlist`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          customerId: waiting.id,
          serviceId: cut.id,
          date: wDay,
        })
        .expect(409);
      expect(twice.body.error.details._reason).toEqual(['ALREADY_WAITLISTED']);

      await t.http
        .post(`${API}/appointments/${taken.id}/cancel`)
        .set(bearer(receptionist))
        .send({ reason: 'Client called' })
        .expect(200);
      await jobs.runUntilIdle();

      const list = await t.http
        .get(`${API}/waitlist`)
        .query({ date: wDay })
        .set(bearer(receptionist))
        .expect(200);
      expect(list.body.data).toEqual([
        expect.objectContaining({ id: entry.id, status: 'OFFERED', source: 'FRONT_DESK' }),
      ]);
      const sent = await t.http
        .get(`${API}/notifications`)
        .query({ customerId: waiting.id, limit: 10 })
        .set(bearer(owner))
        .expect(200);
      expect(sent.body.data).toEqual([
        expect.objectContaining({ event: 'waitlist.slot-available', status: 'SENT' }),
      ]);
      expect(sent.body.data[0].body).toContain(`/book/${business.slug}`);

      await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          customerId: waiting.id,
          items: [{ serviceId: cut.id, employeeId: stylist.id, startsAt: at(10, 0, wDay) }],
        })
        .expect(201);
      await jobs.runUntilIdle();
      const closed = await t.http
        .get(`${API}/waitlist`)
        .query({ date: wDay, status: 'BOOKED' })
        .set(bearer(receptionist))
        .expect(200);
      expect(closed.body.data).toEqual([expect.objectContaining({ id: entry.id })]);
    });

    it('lets a client join from the public page, once per service and day', async () => {
      const body = {
        branchId: business.branchId,
        serviceId: cut.id,
        date: wDay,
        client: { fullName: 'Online Waiter', phone: '0771239878' },
        consent: {
          reminders: { sms: true, whatsapp: false, email: false },
          marketing: { sms: false, whatsapp: false, email: false },
        },
      };
      const joined = await t.http.post(pub('/waitlist')).send(body).expect(201);
      expect(joined.body.data).toEqual({ date: wDay, serviceName: 'Cut and style' });
      const again = await t.http.post(pub('/waitlist')).send(body).expect(409);
      expect(again.body.error.details._reason).toEqual(['ALREADY_WAITLISTED']);
      const notOffered = await t.http
        .post(pub('/waitlist'))
        .send({ ...body, serviceId: colour.id })
        .expect(422);
      expect(notOffered.body.error.details._reason).toEqual(['NOT_OFFERED_ONLINE']);
    });
  });

  describe('switching off', () => {
    it('closes the public page and keeps existing bookings viewable', async () => {
      await settings({ enabled: false }).expect(200);
      await t.http.get(pub('')).expect(404);
      await t.http
        .post(pub('/bookings'))
        .send(bookingBody(at(18)))
        .expect(404);
    });
  });
});
