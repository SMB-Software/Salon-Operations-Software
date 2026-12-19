import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

/**
 * Phase 1 journey in a real browser: sign up → create a business → add a
 * branch → invite a receptionist limited to it → switch business → the
 * receptionist accepts and sees only their branch.
 *
 * Needs the API (MAIL_TRANSPORT=smtp to Mailpit) and Mailpit:
 *   docker compose --profile mail up -d
 *   E2E_JOURNEY=1 pnpm --filter @salon/web test:e2e
 */
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const PASSWORD = 'Correct-Horse-Battery-9';
const run = Date.now().toString(36);
const owner = `owner-${run}@e2e.test`;
const receptionist = `reception-${run}@e2e.test`;
const businessName = `Journey Salon ${run}`;

test.describe.configure({ mode: 'serial' });
test.skip(process.env.E2E_JOURNEY !== '1', 'set E2E_JOURNEY=1 with the API and Mailpit running');

/** The path of the newest emailed link to `to` (e.g. /accept-invite?token=…). */
async function emailedLink(request: APIRequestContext, to: string, path: string): Promise<string> {
  const pattern = new RegExp(`${path.replace('/', '\\/')}\\?token=[A-Za-z0-9_-]{43}`);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const search = await request.get(`${MAILPIT}/api/v1/search`, {
      params: { query: `to:"${to}"` },
    });
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    for (const { ID } of messages ?? []) {
      const message = (await (await request.get(`${MAILPIT}/api/v1/message/${ID}`)).json()) as {
        Text: string;
      };
      const match = message.Text.match(pattern);
      if (match) return match[0];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No ${path} email for ${to}`);
}

/**
 * Navigates and waits for React to hydrate. Typing or clicking into
 * server-rendered markup earlier is lost: forms reset to their defaults
 * when they hydrate. React renders <body>, so its props mark hydration.
 */
async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() =>
    Object.keys(document.body).some((key) => key.startsWith('__reactProps')),
  );
}

async function createBusiness(page: Page, name: string, branch?: { name: string; code: string }) {
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel('Business name').fill(name);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  if (branch) {
    await page.getByLabel('Branch name').fill(branch.name);
    await page.getByLabel('Branch code').fill(branch.code);
  }
  await page.getByRole('button', { name: 'Create business' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button', { name: 'Switch business' })).toContainText(name);
}

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'journey runs on desktop');
});

test('signed-out visitors are sent to sign in', async ({ page }) => {
  await visit(page, '/dashboard');
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);
});

test('owner signs up and creates a business', async ({ page, request }) => {
  await visit(page, '/login');
  await page.getByRole('link', { name: 'Create an account' }).click();
  // The sign-in page has an Email field too: wait for the new page.
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Email').fill(owner);
  await page.getByRole('button', { name: 'Email me a sign-up link' }).click();
  await expect(page.getByText('Check your inbox')).toBeVisible();

  await visit(page, await emailedLink(request, owner, '/sign-up/complete'));
  await page.getByLabel('Your name').fill('Dilani Owner');
  await page.getByLabel('Choose a password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  await createBusiness(page, businessName, { name: 'Colombo', code: 'COL' });
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
});

test('owner adds a branch and invites a receptionist limited to it', async ({ page }) => {
  await visit(page, '/login');
  await page.getByLabel('Email').fill(owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole('link', { name: 'Settings' }).click();
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Branches' })
    .click();
  await page.getByRole('button', { name: 'Add branch' }).click();
  const branchDialog = page.getByRole('dialog');
  await branchDialog.getByLabel('Name').fill('Kandy');
  await branchDialog.getByLabel('Code').fill('KDY');
  await branchDialog.getByRole('button', { name: 'Add branch' }).click();
  await expect(page.getByRole('cell', { name: 'Kandy', exact: true })).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Team' })
    .click();
  await page.getByRole('button', { name: 'Invite someone' }).click();
  const invite = page.getByRole('dialog');
  await invite.getByLabel('Name').fill('Sanduni Reception');
  await invite.getByLabel('Email').fill(receptionist);
  await invite.getByLabel(/^Receptionist/).check();
  await invite.getByLabel(/^All branches/).uncheck();
  await invite.getByLabel(/^Kandy/).check();
  await invite.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('row', { name: /Sanduni Reception/ })).toContainText('Invited');

  // Every change is in the audit log.
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Audit log' })
    .click();
  await expect(page.getByRole('cell', { name: 'Member invited', exact: true })).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'Branch created', exact: true }).first(),
  ).toBeVisible();
});

test('owner creates a second business and switches between them', async ({ page }) => {
  await visit(page, '/login');
  await page.getByLabel('Email').fill(owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole('button', { name: 'Switch business' }).click();
  await page.getByRole('menuitem', { name: 'Create a business' }).click();
  await createBusiness(page, `${businessName} Two`);

  await page.getByRole('button', { name: 'Switch business' }).click();
  await page.getByRole('menuitem', { name: businessName, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Switch business' })).toContainText(businessName);
  await expect(page.getByRole('button', { name: 'Switch business' })).not.toContainText('Two');
});

test('receptionist accepts and only sees their branch', async ({ browser, request }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await visit(page, await emailedLink(request, receptionist, '/accept-invite'));
  await expect(page.getByText(`you're invited to join ${businessName}`)).toBeVisible();
  await page.getByLabel('Choose a password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Receptionists can't open settings: the item isn't offered.
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Branch' })).toContainText('Kandy');
  await page.getByRole('combobox', { name: 'Branch' }).click();
  await expect(page.getByRole('option')).toHaveText(['Kandy']);
  await context.close();
});
