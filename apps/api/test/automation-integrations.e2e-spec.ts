/**
 * Phase 8 acceptance (docs/15-development-roadmap.md): appointment messages
 * flow from bookings through the transactional outbox to the providers; no
 * message is sent without consent; retries and repeated runs are idempotent;
 * a provider outage never blocks a booking; templates follow the client's
 * language and the business's own wording; campaigns reach only consented
 * clients of a segment and carry a way out (STOP, unsubscribe link); delivery
 * receipts move messages forward. Requires the test database.
 */
import { createHmac } from 'node:crypto';
import { addDays, localDate, zonedTimeToUtc } from '@salon/shared';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import { NotificationSender } from '../src/modules/notifications/notification-sender.js';
import {
  MESSAGING_PROVIDERS,
  type MemoryMessagingProvider,
} from '../src/modules/notifications/providers/messaging-provider.js';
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
const WHATSAPP_SECRET = 'e2e-whatsapp-app-secret';
const SMS_SECRET = 'e2e-sms-webhook-secret-long-enough';

interface Message {
  id: string;
  channel: 'SMS' | 'WHATSAPP' | 'EMAIL' | null;
  purpose: string;
  event: string;
  locale: string;
  recipient: string | null;
  subject: string | null;
  body: string;
  status: string;
  skipReason: string | null;
  attempts: number;
  lastError: string | null;
  appointmentId: string | null;
  campaignId: string | null;
}

describe.skipIf(!dbEnabled)('automation and integrations (e2e)', () => {
  let t: TestApp;
  let owner: Session;
  let business: Business;
  let receptionist: Session;
  let jobs: JobsService;
  let sms: MemoryMessagingProvider;
  let whatsapp: MemoryMessagingProvider;
  let email: MemoryMessagingProvider;

  let service: { id: string };
  let stylist: { id: string };
  /** Agreed to appointment messages on WhatsApp and SMS, and to SMS marketing. */
  let amaya: { id: string; phone: string };
  /** No consent at all. */
  let bimal: { id: string; phone: string };
  /** Email only, Sinhala; agreed to appointment and marketing email. */
  let chathu: { id: string; email: string };

  const day = addDays(localDate(new Date(), TZ), 7);
  const at = (hh: number, mm = 0, d = day) => zonedTimeToUtc(d, hh * 60 + mm, TZ).toISOString();
  let slot = 0;
  /** A free half-hour next week (each booking gets its own). */
  const nextSlot = () => {
    const n = slot++;
    return at(9 + Math.floor(n / 2), (n % 2) * 30, addDays(day, Math.floor(n / 16)));
  };

  const book = async (
    customerId: string,
  ): Promise<{ id: string; updatedAt: string; startsAt: string }> =>
    (
      await t.http
        .post(`${API}/appointments`)
        .set(bearer(receptionist))
        .send({
          branchId: business.branchId,
          customerId,
          items: [{ serviceId: service.id, employeeId: stylist.id, startsAt: nextSlot() }],
        })
        .expect(201)
    ).body.data;

  const messages = async (query: Record<string, string>): Promise<Message[]> =>
    (
      await t.http
        .get(`${API}/notifications`)
        .query({ limit: 100, ...query })
        .set(bearer(owner))
        .expect(200)
    ).body.data;

  const clearProviders = () => {
    sms.clear();
    whatsapp.clear();
    email.clear();
  };

  beforeAll(async () => {
    t = await createTestApp();
    jobs = t.app.get(JobsService);
    const providers = t.app.get<Map<string, MemoryMessagingProvider>>(MESSAGING_PROVIDERS);
    sms = providers.get('SMS')!;
    whatsapp = providers.get('WHATSAPP')!;
    email = providers.get('EMAIL')!;
    // Other suites' leftovers must not end up in this suite's queue.
    await jobs.runUntilIdle({ ignoreDelays: true });
    clearProviders();

    const created = await createBusiness(
      t,
      await signUp(t, uniqueEmail('msg-owner')),
      'Message Salon',
    );
    owner = created.session;
    business = created.business;
    receptionist = await addMember(t, owner, 'receptionist', 'Dilini Reception');

    await t.http
      .put(`${API}/branches/${business.branchId}/hours`)
      .set(bearer(owner))
      .send({ hours: ALL_WEEK.map((weekday) => ({ weekday, openMinute: 480, closeMinute: 1260 })) })
      .expect(200);
    service = (
      await t.http
        .post(`${API}/services`)
        .set(bearer(owner))
        .send({ name: 'Blow dry', durationMinutes: 30, price: '2000.00' })
        .expect(201)
    ).body.data;
    stylist = (
      await t.http
        .post(`${API}/employees`)
        .set(bearer(owner))
        .send({ fullName: 'Ishara Stylist', branchId: business.branchId, serviceIds: [service.id] })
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

    const customer = async (body: object) =>
      (await t.http.post(`${API}/customers`).set(bearer(receptionist)).send(body).expect(201)).body
        .data;
    amaya = await customer({
      fullName: 'Amaya Perera',
      phone: '0771234501',
      reminders: { sms: true, whatsapp: true, email: false },
      consent: { sms: true, whatsapp: false, email: false },
    });
    bimal = await customer({ fullName: 'Bimal Silva', phone: '0771234502' });
    chathu = await customer({
      fullName: 'Chathu Fernando',
      email: uniqueEmail('chathu'),
      preferredLocale: 'si-LK',
      reminders: { sms: false, whatsapp: false, email: true },
      consent: { sms: false, whatsapp: false, email: true },
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('appointment messages', () => {
    it('confirms a booking through the outbox, on the first channel the client agreed to', async () => {
      const appointment = await book(amaya.id);
      // Nothing is sent inside the booking request: the outbox is relayed by the worker.
      expect(whatsapp.sent).toHaveLength(0);
      await jobs.runUntilIdle();

      const [message] = await messages({ appointmentId: appointment.id });
      expect(message).toMatchObject({
        channel: 'WHATSAPP',
        event: 'appointment.confirmation',
        purpose: 'TRANSACTIONAL',
        status: 'SENT',
        recipient: amaya.phone,
        locale: 'en-LK',
      });
      expect(message!.body).toContain('Amaya');
      expect(whatsapp.to(amaya.phone)).toHaveLength(1);
    });

    it('sends nothing without consent: the message is logged as skipped', async () => {
      const appointment = await book(bimal.id);
      await jobs.runUntilIdle();
      const [message] = await messages({ appointmentId: appointment.id });
      expect(message).toMatchObject({ status: 'SKIPPED', skipReason: 'NO_CONSENT', channel: null });
      expect([...sms.to(bimal.phone), ...whatsapp.to(bimal.phone)]).toHaveLength(0);
    });

    it('refuses in the database to send a message the client did not agree to', async () => {
      const row = await t.owner.notification.create({
        data: {
          tenantId: business.tenantId,
          customerId: bimal.id,
          channel: 'SMS',
          purpose: 'TRANSACTIONAL',
          event: 'appointment.confirmation',
          locale: 'en-LK',
          recipient: bimal.phone,
          body: 'Forced',
          status: 'PENDING',
          dedupeKey: `forced:${bimal.id}`,
        },
      });
      await expect(
        t.owner.notification.update({
          where: { id: row.id },
          data: { status: 'SENDING', sendingSince: new Date() },
        }),
      ).rejects.toThrow(/consent/i);
      // The sender re-checks too: the message is skipped, never sent.
      expect(await t.app.get(NotificationSender).send(business.tenantId, row.id)).toBe('skipped');
      expect(sms.to(bimal.phone)).toHaveLength(0);
    });

    it('keeps booking during a provider outage and sends once the provider is back', async () => {
      whatsapp.outage = true;
      sms.outage = true;
      const appointment = await book(amaya.id); // 201: the booking does not wait for providers
      await jobs.runUntilIdle();
      let [message] = await messages({ appointmentId: appointment.id });
      expect(message).toMatchObject({ status: 'PENDING', attempts: 1 });
      expect(message!.lastError).toMatch(/outage/i);

      whatsapp.outage = false;
      sms.outage = false;
      const before = whatsapp.to(amaya.phone).length;
      await jobs.runUntilIdle({ ignoreDelays: true });
      [message] = await messages({ appointmentId: appointment.id });
      expect(message).toMatchObject({ status: 'SENT', attempts: 2 });
      expect(whatsapp.to(amaya.phone).length).toBe(before + 1);
    });

    it('is idempotent: relaying, sending and sweeping again change nothing', async () => {
      const appointment = await book(amaya.id);
      await jobs.runUntilIdle();
      const [message] = await messages({ appointmentId: appointment.id });
      const sent = whatsapp.sent.length;

      // A duplicate delivery of the outbox event and of the send job.
      await t.owner.outboxEvent.updateMany({
        where: { tenantId: business.tenantId, aggregateId: appointment.id },
        data: { dispatchedAt: null },
      });
      await jobs.runUntilIdle({ ignoreDelays: true });
      const sender = t.app.get(NotificationSender);
      expect(await sender.send(business.tenantId, message!.id)).toBe('noop');
      expect(whatsapp.sent.length).toBe(sent);
      expect(await messages({ appointmentId: appointment.id })).toHaveLength(1);

      // Reminders: two sweeps in the window plan one reminder.
      const now = new Date(new Date(appointment.startsAt).getTime() - 23 * 3600_000);
      await jobs.runSweep('appointment-reminders', business.tenantId, now);
      await jobs.runSweep('appointment-reminders', business.tenantId, now);
      await jobs.runUntilIdle();
      const reminders = (await messages({ appointmentId: appointment.id })).filter(
        (m) => m.event === 'appointment.reminder',
      );
      expect(reminders).toHaveLength(1);
      expect(reminders[0]).toMatchObject({ status: 'SENT', channel: 'WHATSAPP' });
    });

    it('withdraws the pending reminder of a cancelled appointment and sends the cancellation', async () => {
      const appointment = await book(amaya.id);
      await jobs.runUntilIdle();
      whatsapp.outage = true; // keep the reminder waiting
      sms.outage = true;
      const now = new Date(new Date(appointment.startsAt).getTime() - 20 * 3600_000);
      await jobs.runSweep('appointment-reminders', business.tenantId, now);
      await jobs.runUntilIdle();
      whatsapp.outage = false;
      sms.outage = false;

      await t.http
        .post(`${API}/appointments/${appointment.id}/cancel`)
        .set(bearer(receptionist))
        .send({ reason: 'Client called' })
        .expect(200);
      await jobs.runUntilIdle({ ignoreDelays: true });
      const all = await messages({ appointmentId: appointment.id });
      const byEvent = Object.fromEntries(all.map((m) => [m.event, m.status]));
      expect(byEvent).toMatchObject({
        'appointment.confirmation': 'SENT',
        'appointment.reminder': 'CANCELLED',
        'appointment.cancelled': 'SENT',
      });
    });

    it("writes in the client's language, and uses the business's own template", async () => {
      const appointment = await book(chathu.id);
      await jobs.runUntilIdle();
      const [message] = await messages({ appointmentId: appointment.id });
      expect(message).toMatchObject({ channel: 'EMAIL', locale: 'si-LK', status: 'SENT' });
      expect(message!.body).toMatch(/[\u0D80-\u0DFF]/); // Sinhala script
      expect(email.to(chathu.email)).toHaveLength(1);

      await t.http
        .put(`${API}/notification-templates/appointment.confirmation/WHATSAPP/en-LK`)
        .set(bearer(owner))
        .send({ body: 'Hi {{firstName}}, see you on {{date}} at {{time}}. {{businessName}}' })
        .expect(200);
      const bad = await t.http
        .put(`${API}/notification-templates/appointment.confirmation/WHATSAPP/en-LK`)
        .set(bearer(owner))
        .send({ body: 'Hi {{nope}}' })
        .expect(400);
      expect(bad.body.error.details.body[0]).toMatch(/nope/);

      const second = await book(amaya.id);
      await jobs.runUntilIdle();
      const [custom] = await messages({ appointmentId: second.id });
      expect(custom!.body).toMatch(/^Hi Amaya, see you on .+ Message Salon$/);
    });
  });

  describe('campaigns', () => {
    let segmentId: string;
    let campaignId: string;

    it('previews a segment: who matches, who can be reached on the channel', async () => {
      const preview = await t.http
        .post(`${API}/customer-segments/preview`)
        .set(bearer(owner))
        .send({ rules: { lastVisitWithinDays: 30 }, channel: 'SMS' })
        .expect(200);
      expect(preview.body.data).toMatchObject({ matching: 0, reachable: 0 });

      const invalid = await t.http
        .post(`${API}/customer-segments/preview`)
        .set(bearer(owner))
        .send({ rules: { neverVisited: true, minVisits: 2 } })
        .expect(400);
      expect(invalid.body.error.details['rules.neverVisited']).toBeDefined();

      const segment = await t.http
        .post(`${API}/customer-segments`)
        .set(bearer(owner))
        .send({ name: 'Everyone new', rules: { createdWithinDays: 30 } })
        .expect(201);
      segmentId = segment.body.data.id;
      const reach = await t.http
        .get(`${API}/customer-segments/${segmentId}/reach`)
        .query({ channel: 'SMS' })
        .set(bearer(owner))
        .expect(200);
      expect(reach.body.data).toMatchObject({ matching: 3, reachable: 1 });
      expect(reach.body.data.sample).toEqual([{ id: amaya.id, fullName: 'Amaya Perera' }]);
    });

    it('sends only to clients who agreed to marketing on the channel, with a way out', async () => {
      const draft = await t.http
        .post(`${API}/campaigns`)
        .set(bearer(owner))
        .send({
          name: 'December offer',
          segmentId,
          channel: 'SMS',
          body: 'Hi {{firstName}}, 20% off this week at {{businessName}}.',
        })
        .expect(201);
      campaignId = draft.body.data.id;
      expect(draft.body.data.status).toBe('DRAFT');

      const sent = await t.http
        .post(`${API}/campaigns/${campaignId}/send`)
        .set(bearer(owner))
        .send({})
        .expect(200);
      expect(sent.body.data.status).toBe('SENDING');
      await jobs.runUntilIdle();

      const campaign = await t.http
        .get(`${API}/campaigns/${campaignId}`)
        .set(bearer(owner))
        .expect(200);
      expect(campaign.body.data).toMatchObject({
        status: 'SENT',
        stats: { recipients: 1, sent: 1, pending: 0 },
      });
      const texts = sms.to(amaya.phone).filter((m) => m.body.includes('20% off'));
      expect(texts).toHaveLength(1);
      expect(texts[0]!.body).toContain('Hi Amaya');
      expect(texts[0]!.body).toContain('STOP');
      expect(sms.to(bimal.phone)).toHaveLength(0);

      // Sent campaigns are final; the marketing team hears about it.
      await t.http
        .patch(`${API}/campaigns/${campaignId}`)
        .set(bearer(owner))
        .send({ name: 'Changed' })
        .expect(409);
      const inbox = await t.http.get(`${API}/inbox`).set(bearer(owner)).expect(200);
      expect(inbox.body.data.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ kind: 'CAMPAIGN_SENT' })]),
      );
    });

    it('withdraws SMS marketing consent when the client replies STOP', async () => {
      await t.http
        .post(`${API}/webhooks/sms`)
        .set('x-webhook-secret', 'wrong')
        .send({ type: 'reply', from: '0771234501', text: 'STOP' })
        .expect(401);
      const res = await t.http
        .post(`${API}/webhooks/sms`)
        .set('x-webhook-secret', SMS_SECRET)
        .send({ type: 'reply', from: '077 123 4501', text: 'stop' })
        .expect(200);
      expect(res.body.data.optOuts).toBe(1);
      const customer = await t.http
        .get(`${API}/customers/${amaya.id}`)
        .set(bearer(owner))
        .expect(200);
      expect(customer.body.data.consent.sms).toBe(false);
      // Appointment messages are a separate consent and stay on.
      expect(customer.body.data.reminders.sms).toBe(true);
    });

    it('unsubscribes from marketing email through the link in the email', async () => {
      const draft = await t.http
        .post(`${API}/campaigns`)
        .set(bearer(owner))
        .send({
          name: 'Newsletter',
          segmentId,
          channel: 'EMAIL',
          subject: 'News from {{businessName}}',
          body: 'Dear {{customerName}}, our new menu is here.',
        })
        .expect(201);
      await t.http
        .post(`${API}/campaigns/${draft.body.data.id}/send`)
        .set(bearer(owner))
        .send({})
        .expect(200);
      await jobs.runUntilIdle();
      const mail = email.to(chathu.email).find((m) => m.subject === 'News from Message Salon');
      const token = mail?.body.match(/unsubscribe\?token=([^\s]+)/)?.[1];
      expect(token).toBeDefined();

      await t.http
        .post(`${API}/messaging/unsubscribe`)
        .send({ token: `${token}x` })
        .expect(400);
      const res = await t.http
        .post(`${API}/messaging/unsubscribe`)
        .send({ token: decodeURIComponent(token!) })
        .expect(200);
      expect(res.body.data.channel).toBe('EMAIL');
      const customer = await t.http
        .get(`${API}/customers/${chathu.id}`)
        .set(bearer(owner))
        .expect(200);
      expect(customer.body.data.consent.email).toBe(false);
    });

    it('schedules a campaign, and cancels it before it goes out', async () => {
      const draft = await t.http
        .post(`${API}/campaigns`)
        .set(bearer(owner))
        .send({ name: 'Later', segmentId, channel: 'SMS', body: 'See you soon' })
        .expect(201);
      const scheduledAt = new Date(Date.now() + 3600_000).toISOString();
      const res = await t.http
        .post(`${API}/campaigns/${draft.body.data.id}/send`)
        .set(bearer(owner))
        .send({ scheduledAt })
        .expect(200);
      expect(res.body.data).toMatchObject({ status: 'SCHEDULED', scheduledAt });

      const cancelled = await t.http
        .post(`${API}/campaigns/${draft.body.data.id}/cancel`)
        .set(bearer(owner))
        .expect(200);
      expect(cancelled.body.data.status).toBe('CANCELLED');
      // Not picked up when its time comes.
      await jobs.runTask('campaigns', new Date(Date.now() + 2 * 3600_000));
      await jobs.runUntilIdle();
      expect((await messages({ campaignId: draft.body.data.id })).length).toBe(0);
    });

    it('refuses a channel the business turned off (422 CHANNEL_UNAVAILABLE)', async () => {
      await t.http
        .put(`${API}/notification-settings`)
        .set(bearer(owner))
        .send({ channels: { SMS: false, WHATSAPP: true, EMAIL: true } })
        .expect(200);
      const draft = await t.http
        .post(`${API}/campaigns`)
        .set(bearer(owner))
        .send({ name: 'Off', segmentId, channel: 'SMS', body: 'Nope' })
        .expect(201);
      const res = await t.http
        .post(`${API}/campaigns/${draft.body.data.id}/send`)
        .set(bearer(owner))
        .send({})
        .expect(422);
      expect(res.body.error.details._reason).toEqual(['CHANNEL_UNAVAILABLE']);
      await t.http
        .put(`${API}/notification-settings`)
        .set(bearer(owner))
        .send({ channels: { SMS: true, WHATSAPP: true, EMAIL: true } })
        .expect(200);
    });
  });

  describe('delivery receipts', () => {
    const sign = (body: string, secret = WHATSAPP_SECRET) =>
      `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

    it('moves a WhatsApp message to DELIVERED and READ on signed receipts only', async () => {
      const appointment = await book(amaya.id);
      await jobs.runUntilIdle();
      const [message] = await messages({ appointmentId: appointment.id });
      const payload = (status: string) =>
        JSON.stringify({
          entry: [
            {
              changes: [
                {
                  value: {
                    statuses: [{ id: 'wamid.test', status, biz_opaque_callback_data: message!.id }],
                  },
                },
              ],
            },
          ],
        });

      const unsigned = payload('delivered');
      await t.http
        .post(`${API}/webhooks/whatsapp`)
        .set('content-type', 'application/json')
        .set('x-hub-signature-256', sign(unsigned, 'wrong-secret'))
        .send(unsigned)
        .expect(401);

      for (const status of ['read', 'delivered']) {
        const body = payload(status);
        await t.http
          .post(`${API}/webhooks/whatsapp`)
          .set('content-type', 'application/json')
          .set('x-hub-signature-256', sign(body))
          .send(body)
          .expect(200);
      }
      const detail = await t.http
        .get(`${API}/notifications/${message!.id}`)
        .set(bearer(owner))
        .expect(200);
      // A late "delivered" never moves a read message back.
      expect(detail.body.data.status).toBe('READ');
      expect(
        detail.body.data.deliveries.filter((d: { kind: string }) => d.kind === 'RECEIPT'),
      ).toHaveLength(2);
    });

    it('answers the WhatsApp subscription challenge with the right token only', async () => {
      const ok = await t.http
        .get(`${API}/webhooks/whatsapp`)
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'e2e-whatsapp-verify-token',
          'hub.challenge': '12345',
        })
        .expect(200);
      expect(ok.text).toBe('12345');
      await t.http
        .get(`${API}/webhooks/whatsapp`)
        .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'x', 'hub.challenge': '1' })
        .expect(403);
    });
  });

  describe('access', () => {
    it('lets reception read the message log but not change messaging or campaigns', async () => {
      await t.http.get(`${API}/notifications`).set(bearer(receptionist)).expect(200);
      await t.http
        .put(`${API}/notification-settings`)
        .set(bearer(receptionist))
        .send({ reminders: false })
        .expect(403);
      await t.http.get(`${API}/campaigns`).set(bearer(receptionist)).expect(403);
      await t.http
        .post(`${API}/customer-segments`)
        .set(bearer(receptionist))
        .send({ name: 'x', rules: {} })
        .expect(403);
    });
  });
});
