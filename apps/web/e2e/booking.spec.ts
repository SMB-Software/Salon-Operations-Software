import { type APIRequestContext, expect, test } from '@playwright/test';
import { API_URL, APP_ORIGIN, emailedLink, PASSWORD, visit } from './support';

/**
 * Phase 2 acceptance in a real browser, on a landscape tablet: a receptionist
 * books a two-service appointment with two staff in under 30 seconds, and it
 * appears on the calendar. The business, staff and services are set up
 * through the API first.
 *
 * Needs the API (MAIL_TRANSPORT=smtp to Mailpit) and Mailpit:
 *   docker compose --profile mail up -d
 *   E2E_JOURNEY=1 pnpm --filter @salon/web test:e2e booking
 */
const run = Date.now().toString(36);
const owner = `booking-${run}@e2e.test`;

test.skip(process.env.E2E_JOURNEY !== '1', 'set E2E_JOURNEY=1 with the API and Mailpit running');
test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'the tablet viewport is set above; one run is enough');
});

async function call<T>(
  request: APIRequestContext,
  method: 'get' | 'post' | 'put',
  path: string,
  token: string | null,
  data?: unknown,
): Promise<T> {
  const res = await request[method](`${API_URL}${path}`, {
    headers: { Origin: APP_ORIGIN, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(data === undefined ? {} : { data }),
  });
  if (!res.ok())
    throw new Error(`${method.toUpperCase()} ${path} → ${res.status()} ${await res.text()}`);
  return ((await res.json()) as { data: T }).data;
}

/** Owner, business, opening hours, two services and two rostered staff. */
async function seed(request: APIRequestContext) {
  await call(request, 'post', '/auth/sign-up', null, { email: owner });
  const link = await emailedLink(request, owner, '/sign-up/complete');
  const token = new URL(link, APP_ORIGIN).searchParams.get('token');
  const signedUp = await call<{ accessToken: string }>(
    request,
    'post',
    '/auth/sign-up/complete',
    null,
    {
      token,
      fullName: 'Booking Owner',
      password: PASSWORD,
    },
  );
  const tenant = await call<{ id: string }>(request, 'post', '/tenants', signedUp.accessToken, {
    business: {
      name: `Booking Salon ${run}`,
      countryCode: 'LK',
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      defaultLocale: 'en-LK',
    },
    branch: { name: 'Colombo', code: 'COL' },
  });
  const { accessToken } = await call<{ accessToken: string }>(
    request,
    'post',
    '/auth/switch-tenant',
    signedUp.accessToken,
    {
      tenantId: tenant.id,
    },
  );
  const [branch] = await call<{ id: string }[]>(request, 'get', '/branches', accessToken);
  const branchId = branch!.id;
  const week = [1, 2, 3, 4, 5, 6, 7];
  await call(request, 'put', `/branches/${branchId}/hours`, accessToken, {
    hours: week.map((weekday) => ({ weekday, openMinute: 360, closeMinute: 1320 })),
  });
  for (const service of [
    { name: 'Haircut', durationMinutes: 30, price: '1500.00' },
    { name: 'Colour', durationMinutes: 60, price: '6000.00' },
  ]) {
    await call(request, 'post', '/services', accessToken, service);
  }
  for (const fullName of ['Nimal Barber', 'Kumari Stylist']) {
    const employee = await call<{ id: string }>(request, 'post', '/employees', accessToken, {
      fullName,
      branchId,
    });
    await call(request, 'put', `/employees/${employee.id}/schedule`, accessToken, {
      shifts: week.map((weekday) => ({ weekday, branchId, startMinute: 360, endMinute: 1320 })),
    });
  }
  await call(request, 'post', '/customers', accessToken, {
    fullName: 'Amaya Perera',
    phone: '0771234567',
  });
}

test('front desk books two services with two staff in under 30 seconds', async ({
  page,
  request,
}) => {
  await seed(request);

  await visit(page, '/login');
  await page.getByLabel('Email').fill(owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Appointments' }).click();
  // The dev server compiles the calendar on first visit: allow for that (not timed).
  await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible({
    timeout: 60_000,
  });
  // Tomorrow, so the test never runs into closing time.
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByRole('group', { name: "Nimal Barber's day" })).toBeVisible();

  const started = Date.now();
  await page.getByRole('button', { name: 'New booking' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Client').fill('0771234');
  await sheet.getByRole('button', { name: /Amaya Perera/ }).click();
  await sheet.getByLabel('Service 1', { exact: true }).selectOption({ label: 'Haircut · 30 min' });
  await sheet.getByLabel('Staff for service 1').selectOption({ label: 'Nimal Barber' });
  await sheet.getByRole('button', { name: 'Add another service' }).click();
  await sheet.getByLabel('Service 2', { exact: true }).selectOption({ label: 'Colour · 1 h' });
  await sheet.getByLabel('Staff for service 2').selectOption({ label: 'Kumari Stylist' });
  await sheet.getByRole('radio').first().click();
  await sheet.getByRole('button', { name: 'Book', exact: true }).click();
  await expect(page.getByText(/^Booked: Amaya Perera/)).toBeVisible();
  const seconds = (Date.now() - started) / 1000;
  expect(seconds, `booking took ${seconds.toFixed(1)}s`).toBeLessThan(30);

  // Both lines appear in their people's columns.
  await expect(
    page
      .getByRole('group', { name: "Nimal Barber's day" })
      .getByRole('button', { name: /Amaya Perera, Haircut/ }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: "Kumari Stylist's day" })
      .getByRole('button', { name: /Amaya Perera, Colour/ }),
  ).toBeVisible();

  // Open it and check the client in.
  await page.getByRole('button', { name: /Amaya Perera, Haircut/ }).click();
  const details = page.getByRole('dialog');
  await expect(details.getByText('Total')).toBeVisible();
  await details.getByRole('button', { name: 'Check in' }).click();
  await expect(details.getByText('Checked in', { exact: true }).first()).toBeVisible();
});
