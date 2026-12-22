/**
 * Shared set-up for the database-backed e2e suites: a full app on the test
 * database, the in-memory mailbox, an owner-role client for fixtures, and
 * helpers for the common journeys (sign up, create a business, sign in).
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PERMISSION_CATALOG } from '@salon/shared';
import request, { type Response } from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { MAIL_TRANSPORT, type MemoryMailTransport } from '../../src/modules/mail/mail-transport.js';

export const dbEnabled = Boolean(
  process.env.TEST_DATABASE_URL &&
  process.env.TEST_SYSTEM_DATABASE_URL &&
  process.env.TEST_MIGRATION_DATABASE_URL,
);

export const PASSWORD = 'Correct-Horse-Battery-9';
export const ORIGIN = 'http://localhost:3000';
export const COOKIE_NAME = 'salon_rt';
export const API = '/api/v1';

export interface TestApp {
  app: INestApplication;
  http: ReturnType<typeof request>;
  mail: MemoryMailTransport;
  /** Owner-role client: fixtures and assertions only, never the code under test. */
  owner: PrismaClient;
  close(): Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const owner = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL! }),
  });
  // Onboarding copies system roles from the permission catalog (pnpm db:seed).
  for (const permission of PERMISSION_CATALOG) {
    await owner.permission.upsert({
      where: { key: permission.key },
      create: permission,
      update: { scope: permission.scope, description: permission.description },
    });
  }

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: ['error'], rawBody: true });
  configureApp(app);
  await app.init();

  return {
    app,
    http: request(app.getHttpServer()),
    mail: app.get<MemoryMailTransport>(MAIL_TRANSPORT),
    owner,
    async close() {
      await app.close();
      await owner.$disconnect();
    },
  };
}

export const uniqueEmail = (label: string): string =>
  `${label}-${randomUUID().slice(0, 8)}@e2e.test`;

/** The token in the last email sent to `to`. */
export function tokenFor(t: TestApp, to: string): string {
  const message = t.mail.lastTo(to);
  const token = message?.text.match(/token=([A-Za-z0-9_-]{43})/)?.[1];
  if (!token) throw new Error(`No token emailed to ${to}`);
  return token;
}

/** The refresh cookie value set by a response, if any. */
export function refreshCookie(res: Response): string | undefined {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((c) => c.startsWith(`${COOKIE_NAME}=`));
  const value = cookie?.split(';')[0]?.slice(COOKIE_NAME.length + 1);
  return value || undefined;
}

export interface Session {
  userId: string;
  email: string;
  accessToken: string;
  cookie: string;
}

export const bearer = (session: Session | string): { Authorization: string } => ({
  Authorization: `Bearer ${typeof session === 'string' ? session : session.accessToken}`,
});

function toSession(res: Response, email: string): Session {
  const body = res.body.data;
  return {
    userId: body.me.user.id,
    email,
    accessToken: body.accessToken,
    cookie: refreshCookie(res) ?? '',
  };
}

/** Sign up through the emailed link (which also verifies the address). */
export async function signUp(t: TestApp, email: string, fullName = 'Test Owner'): Promise<Session> {
  await t.http.post(`${API}/auth/sign-up`).send({ email }).expect(202);
  const res = await t.http
    .post(`${API}/auth/sign-up/complete`)
    .send({ token: tokenFor(t, email), fullName, password: PASSWORD })
    .expect(200);
  return toSession(res, email);
}

export async function signIn(t: TestApp, email: string, password = PASSWORD): Promise<Session> {
  const res = await t.http.post(`${API}/auth/sign-in`).send({ email, password }).expect(200);
  return toSession(res, email);
}

export async function switchTenant(
  t: TestApp,
  session: Session,
  tenantId: string,
): Promise<Session> {
  const res = await t.http
    .post(`${API}/auth/switch-tenant`)
    .set(bearer(session))
    .send({ tenantId })
    .expect(200);
  return { ...session, accessToken: res.body.data.accessToken };
}

export interface Business {
  tenantId: string;
  slug: string;
  branchId: string;
}

/** POST /tenants, then switch into the new business. */
export async function createBusiness(
  t: TestApp,
  session: Session,
  name: string,
  branchCode = 'MAIN',
): Promise<{ business: Business; session: Session }> {
  const res = await t.http
    .post(`${API}/tenants`)
    .set(bearer(session))
    .send({
      business: {
        name,
        countryCode: 'LK',
        currencyCode: 'LKR',
        timezone: 'Asia/Colombo',
        defaultLocale: 'en-LK',
      },
      branch: { name: `${name} main`, code: branchCode },
    })
    .expect(201);
  const tenantId = res.body.data.id as string;
  const switched = await switchTenant(t, session, tenantId);
  const branches = await t.http.get(`${API}/branches`).set(bearer(switched)).expect(200);
  return {
    business: { tenantId, slug: res.body.data.slug, branchId: branches.body.data[0].id },
    session: switched,
  };
}

/** Role id by key in the active business of `session`. */
export async function roleId(t: TestApp, session: Session | string, key: string): Promise<string> {
  const res = await t.http.get(`${API}/roles`).set(bearer(session)).expect(200);
  const role = (res.body.data as { id: string; key: string }[]).find((r) => r.key === key);
  if (!role) throw new Error(`Role ${key} not found`);
  return role.id;
}

/** Invite someone with one role (all branches) and accept; returns their session. */
export async function addMember(
  t: TestApp,
  admin: Session,
  roleKey: string,
  fullName: string,
): Promise<Session> {
  const email = uniqueEmail(roleKey);
  await t.http
    .post(`${API}/users/invitations`)
    .set(bearer(admin))
    .send({ email, fullName, roleIds: [await roleId(t, admin, roleKey)], allBranches: true })
    .expect(201);
  const res = await t.http
    .post(`${API}/auth/accept-invite`)
    .send({ token: tokenFor(t, email), password: PASSWORD })
    .expect(200);
  return {
    userId: res.body.data.auth.me.user.id,
    email,
    accessToken: res.body.data.auth.accessToken,
    cookie: '',
  };
}
