/**
 * Authentication flows over HTTP: sign-up, sign-in, refresh rotation and
 * reuse detection, lockout, password reset and enumeration safety.
 * Requires the test database (see test/setup-env.ts).
 */
import { setTimeout as sleep } from 'node:timers/promises';
import {
  API,
  bearer,
  COOKIE_NAME,
  createTestApp,
  dbEnabled,
  ORIGIN,
  PASSWORD,
  refreshCookie,
  signIn,
  signUp,
  type TestApp,
  tokenFor,
  uniqueEmail,
} from './support/harness.js';

describe.skipIf(!dbEnabled)('auth (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  const refresh = (cookie: string) =>
    t.http.post(`${API}/auth/refresh`).set('Cookie', `${COOKIE_NAME}=${cookie}`);

  describe('sign-up', () => {
    it('answers the same for new and existing addresses', async () => {
      const existing = uniqueEmail('existing');
      await signUp(t, existing);
      const fresh = uniqueEmail('fresh');

      const a = await t.http.post(`${API}/auth/sign-up`).send({ email: fresh }).expect(202);
      const b = await t.http.post(`${API}/auth/sign-up`).send({ email: existing }).expect(202);
      expect(a.body).toEqual(b.body);

      // Only the mailbox tells them apart.
      expect(t.mail.lastTo(fresh)?.text).toMatch(/token=/);
      expect(t.mail.lastTo(existing)?.text).not.toMatch(/sign-up\/complete\?token=/);
    });

    it('signs the new user in with a verified address and no business', async () => {
      const email = uniqueEmail('new');
      await t.http.post(`${API}/auth/sign-up`).send({ email }).expect(202);
      const res = await t.http
        .post(`${API}/auth/sign-up/complete`)
        .send({ token: tokenFor(t, email), fullName: 'Nimal Perera', password: PASSWORD })
        .expect(200);

      expect(res.body.data.me).toMatchObject({
        user: { email, fullName: 'Nimal Perera', emailVerified: true },
        tenants: [],
        activeTenant: null,
      });
      const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
        c.startsWith(`${COOKIE_NAME}=`),
      )!;
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      expect(res.headers['cache-control']).toMatch(/no-store/);
    });

    it('rejects a sign-up link used twice', async () => {
      const email = uniqueEmail('twice');
      await t.http.post(`${API}/auth/sign-up`).send({ email }).expect(202);
      const token = tokenFor(t, email);
      const body = { token, fullName: 'Twice', password: PASSWORD };
      await t.http.post(`${API}/auth/sign-up/complete`).send(body).expect(200);
      const again = await t.http.post(`${API}/auth/sign-up/complete`).send(body).expect(422);
      expect(again.body.error.details._reason).toEqual(['INVALID_TOKEN']);
    });

    it('rejects weak passwords', async () => {
      const email = uniqueEmail('weak');
      await t.http.post(`${API}/auth/sign-up`).send({ email }).expect(202);
      const res = await t.http
        .post(`${API}/auth/sign-up/complete`)
        .send({ token: tokenFor(t, email), fullName: 'Weak', password: 'password123' });
      expect(res.status).toBe(422);
    });
  });

  describe('sign-in', () => {
    it('gives the same answer for an unknown email and a wrong password', async () => {
      const email = uniqueEmail('enum');
      await signUp(t, email);
      const unknown = await t.http
        .post(`${API}/auth/sign-in`)
        .send({ email: uniqueEmail('nobody'), password: PASSWORD })
        .expect(401);
      const wrong = await t.http
        .post(`${API}/auth/sign-in`)
        .send({ email, password: 'Wrong-Password-123' })
        .expect(401);
      expect(wrong.body.error.message).toBe(unknown.body.error.message);
    });

    it('accepts any letter case in the email', async () => {
      const email = uniqueEmail('case');
      await signUp(t, email);
      await t.http
        .post(`${API}/auth/sign-in`)
        .send({ email: email.toUpperCase(), password: PASSWORD })
        .expect(200);
    });

    it('locks the account after repeated failures, without saying so', async () => {
      const email = uniqueEmail('lock');
      await signUp(t, email);
      for (let i = 0; i < 5; i += 1) {
        await t.http
          .post(`${API}/auth/sign-in`)
          .send({ email, password: 'Wrong-Password-123' })
          .expect(401);
      }
      const locked = await t.http
        .post(`${API}/auth/sign-in`)
        .send({ email, password: PASSWORD })
        .expect(401);
      expect(locked.body.error.message).toMatch(/invalid email or password/i);

      const user = await t.owner.user.findUniqueOrThrow({ where: { email } });
      expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    });

    it('refuses cookie-setting requests from foreign origins', async () => {
      await t.http
        .post(`${API}/auth/sign-in`)
        .set('Origin', 'https://evil.example')
        .send({ email: uniqueEmail('x'), password: PASSWORD })
        .expect(403);
      await t.http
        .post(`${API}/auth/sign-in`)
        .set('Origin', ORIGIN)
        .send({ email: uniqueEmail('x'), password: PASSWORD })
        .expect(401);
    });

    it('requires a valid access token on protected routes', async () => {
      await t.http.get(`${API}/auth/me`).expect(401);
      await t.http.get(`${API}/auth/me`).set(bearer('not-a-jwt')).expect(401);
    });
  });

  describe('refresh tokens', () => {
    it('rotates the refresh token on every use', async () => {
      const session = await signUp(t, uniqueEmail('rotate'));
      const first = await refresh(session.cookie).expect(200);
      const next = refreshCookie(first)!;
      expect(next).toBeDefined();
      expect(next).not.toBe(session.cookie);
      expect(first.body.data.accessToken).toEqual(expect.any(String));
      await refresh(next).expect(200);
    });

    it('tolerates a replay within the grace window (parallel tabs)', async () => {
      const session = await signUp(t, uniqueEmail('grace'));
      const rotated = await refresh(session.cookie).expect(200);
      const replay = await refresh(session.cookie).expect(200);
      expect(refreshCookie(replay)).toBeUndefined(); // keeps the cookie the other tab got
      await refresh(refreshCookie(rotated)!).expect(200);
    });

    it('revokes the whole session when a rotated token is reused later', async () => {
      const session = await signUp(t, uniqueEmail('reuse'));
      const rotated = await refresh(session.cookie).expect(200);
      const current = refreshCookie(rotated)!;

      await sleep(1_500); // past REFRESH_REUSE_GRACE_SECONDS
      await refresh(session.cookie).expect(401);
      // The legitimate holder is signed out too: the session is gone.
      await refresh(current).expect(401);

      const row = await t.owner.authSession.findFirstOrThrow({
        where: { userId: session.userId },
      });
      expect(row.revokedReason).toBe('TOKEN_REUSE');
    });

    it('rejects a missing or malformed cookie', async () => {
      await t.http.post(`${API}/auth/refresh`).expect(401);
      await refresh('short').expect(401);
    });

    it('ends the session on sign-out', async () => {
      const session = await signUp(t, uniqueEmail('signout'));
      await t.http
        .post(`${API}/auth/sign-out`)
        .set('Cookie', `${COOKIE_NAME}=${session.cookie}`)
        .send({})
        .expect(204);
      await refresh(session.cookie).expect(401);
      // The access token is checked against the session too.
      await t.http.get(`${API}/auth/me`).set(bearer(session)).expect(401);
    });
  });

  describe('password reset', () => {
    it('answers the same for unknown addresses', async () => {
      const unknown = uniqueEmail('ghost');
      await t.http.post(`${API}/auth/forgot-password`).send({ email: unknown }).expect(202);
      expect(t.mail.lastTo(unknown)).toBeUndefined();
    });

    it('resets the password and signs out every session', async () => {
      const email = uniqueEmail('reset');
      const session = await signUp(t, email);
      await t.http.post(`${API}/auth/forgot-password`).send({ email }).expect(202);
      const newPassword = 'Another-Strong-Passphrase-7';
      await t.http
        .post(`${API}/auth/reset-password`)
        .send({ token: tokenFor(t, email), password: newPassword })
        .expect(204);

      await refresh(session.cookie).expect(401);
      await t.http.post(`${API}/auth/sign-in`).send({ email, password: PASSWORD }).expect(401);
      await signIn(t, email, newPassword);
    });
  });

  describe('profile', () => {
    it('changes the password with the current one only', async () => {
      const email = uniqueEmail('change');
      const session = await signUp(t, email);
      const wrong = await t.http
        .post(`${API}/auth/change-password`)
        .set(bearer(session))
        .send({ currentPassword: 'Not-The-Password-1', newPassword: 'Brand-New-Passphrase-8' })
        .expect(422);
      expect(wrong.body.error.details._reason).toEqual(['WRONG_PASSWORD']);

      await t.http
        .post(`${API}/auth/change-password`)
        .set(bearer(session))
        .send({ currentPassword: PASSWORD, newPassword: 'Brand-New-Passphrase-8' })
        .expect(204);
      // This session stays signed in.
      await t.http.get(`${API}/auth/me`).set(bearer(session)).expect(200);
      await signIn(t, email, 'Brand-New-Passphrase-8');
    });

    it('updates the name and language', async () => {
      const session = await signUp(t, uniqueEmail('profile'));
      const res = await t.http
        .patch(`${API}/auth/me`)
        .set(bearer(session))
        .send({ fullName: 'Kamala Silva', preferredLocale: 'si-LK' })
        .expect(200);
      expect(res.body.data.user).toMatchObject({
        fullName: 'Kamala Silva',
        preferredLocale: 'si-LK',
      });
    });
  });
});
