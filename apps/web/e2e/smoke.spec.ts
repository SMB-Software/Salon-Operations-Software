import { expect, test } from '@playwright/test';

// Runs without the API: pages render and validate on their own.

test('login validates input before calling the API', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Enter a valid email address')).toBeVisible();
  await expect(page.getByText('Enter your password')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
    'href',
    '/forgot-password',
  );
});

test('emailed links without a token explain what to do', async ({ page }) => {
  await page.goto('/reset-password');
  await expect(page.getByText(/invalid or has expired/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Request a new one' })).toHaveAttribute(
    'href',
    '/forgot-password',
  );
});
