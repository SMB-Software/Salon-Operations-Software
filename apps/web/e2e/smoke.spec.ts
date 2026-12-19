import { expect, test } from '@playwright/test';

test('root redirects to the dashboard shell', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByLabel('Key figures')).toBeVisible();
});

test('login validates input and does not fake a sign-in', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Enter a valid email address')).toBeVisible();

  await page.getByLabel('Email').fill('owner@salon.lk');
  await page.getByLabel('Password').fill('secret-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Filter by text: in dev, Next's build indicator is also a role=status element.
  await expect(page.getByRole('status').filter({ hasText: 'not available yet' })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('mobile navigation opens in a sheet', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Dashboard' })).toBeVisible();
});
