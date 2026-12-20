import type { APIRequestContext, Page } from '@playwright/test';

/** Shared helpers for the browser journeys (need the API and Mailpit running). */
export const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
export const APP_ORIGIN = 'http://localhost:3000';
export const PASSWORD = 'Correct-Horse-Battery-9';

/** The path of the newest emailed link to `to` (e.g. /accept-invite?token=…). */
export async function emailedLink(
  request: APIRequestContext,
  to: string,
  path: string,
): Promise<string> {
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
export async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() =>
    Object.keys(document.body).some((key) => key.startsWith('__reactProps')),
  );
}
