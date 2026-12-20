import { type APIRequestContext, expect, test } from '@playwright/test';
import { API_URL, APP_ORIGIN, emailedLink, PASSWORD, visit } from './support';

/**
 * Phase 3 in a real browser, on a landscape tablet: the front desk checks out
 * a checked-in client at the point of sale (service charge and VAT), takes
 * cash with change, prints the receipt and finds the invoice under Sales.
 * The business, catalogue, taxes and the open cash drawer are set up through
 * the API first.
 *
 * Needs the API (MAIL_TRANSPORT=smtp to Mailpit) and Mailpit:
 *   docker compose --profile mail up -d
 *   E2E_JOURNEY=1 pnpm --filter @salon/web test:e2e pos
 */
const run = Date.now().toString(36);
const owner = `pos-${run}@e2e.test`;

test.skip(process.env.E2E_JOURNEY !== '1', 'set E2E_JOURNEY=1 with the API and Mailpit running');
test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'the tablet viewport is set above; one run is enough');
});

async function call<T>(
  request: APIRequestContext,
  method: 'get' | 'post' | 'put' | 'patch',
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

/** Owner, business with 10% service charge and 18% VAT, a service, a walk-in, an open drawer. */
async function seed(request: APIRequestContext) {
  await call(request, 'post', '/auth/sign-up', null, { email: owner });
  const link = await emailedLink(request, owner, '/sign-up/complete');
  const token = new URL(link, APP_ORIGIN).searchParams.get('token');
  const signedUp = await call<{ accessToken: string }>(
    request,
    'post',
    '/auth/sign-up/complete',
    null,
    { token, fullName: 'POS Owner', password: PASSWORD },
  );
  const tenant = await call<{ id: string }>(request, 'post', '/tenants', signedUp.accessToken, {
    business: {
      name: `POS Salon ${run}`,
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
    { tenantId: tenant.id },
  );
  const [branch] = await call<{ id: string }[]>(request, 'get', '/branches', accessToken);
  const branchId = branch!.id;

  await call(request, 'patch', '/settings', accessToken, { serviceChargeRate: '10' });
  await call(request, 'post', '/sales/tax-rates', accessToken, { name: 'VAT', rate: '18' });
  const service = await call<{ id: string }>(request, 'post', '/services', accessToken, {
    name: 'Haircut',
    durationMinutes: 30,
    price: '2500.00',
  });
  const employee = await call<{ id: string }>(request, 'post', '/employees', accessToken, {
    fullName: 'Nimal Barber',
    branchId,
  });
  const customer = await call<{ id: string }>(request, 'post', '/customers', accessToken, {
    fullName: 'Amaya Perera',
    phone: '0771234567',
  });
  // A walk-in is checked in at once: it waits in the till's "Ready to pay" list.
  await call(request, 'post', '/appointments', accessToken, {
    branchId,
    customerId: customer.id,
    source: 'WALK_IN',
    allowOutsideAvailability: true,
    items: [{ serviceId: service.id, employeeId: employee.id, startsAt: new Date().toISOString() }],
  });
  await call(request, 'post', '/sales/cash-drawer/sessions', accessToken, {
    branchId,
    openingFloat: '5000',
  });
}

test('front desk checks out a client in cash and prints the receipt', async ({ page, request }) => {
  await seed(request);

  await visit(page, '/login');
  await page.getByLabel('Email').fill(owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Point of sale' }).click();
  // The dev server compiles the route on first visit: allow for that.
  await expect(page.getByRole('heading', { name: 'Point of sale' })).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole('button', { name: /Amaya Perera/ }).click();
  // 2500 + 10% service charge + 18% VAT on 2750.
  const charge = page.getByRole('button', { name: /Charge/ });
  await expect(charge).toHaveText(/3,245\.00/);
  await charge.click();

  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Cash handed over (optional)').fill('5000');
  await expect(dialog.getByText(/Change:/)).toContainText('1,755.00');
  await dialog.getByRole('button', { name: /Take/ }).click();

  const done = page.getByRole('status').filter({ hasText: 'Paid' });
  await expect(done).toContainText(/COL-000001/);
  await expect(done).toContainText('1,755.00');

  // The receipt opens in a new tab, without the app shell.
  const [receipt] = await Promise.all([
    page.waitForEvent('popup'),
    done.getByRole('link', { name: 'Print receipt' }).click(),
  ]);
  const article = receipt.getByRole('article', { name: /Receipt/ });
  await expect(article).toBeVisible({ timeout: 60_000 });
  await expect(article).toContainText(`POS Salon ${run}`);
  await expect(article).toContainText('3,245.00');
  await receipt.close();

  // The visit left the queue, and the invoice is listed under Sales.
  await expect(page.getByText('No one waiting to pay')).toBeVisible();
  await page.getByRole('link', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByRole('link', { name: /COL-000001/ })).toBeVisible({ timeout: 60_000 });
});
