import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { messagesFor } from '@/i18n/messages';

/** Renders with the app's providers (fresh query client, en-LK messages). */
export function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider
        locale="en-LK"
        messages={messagesFor('en-LK')}
        timeZone="Asia/Colombo"
      >
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

/** A fetch Response with the API envelope. */
export function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const sampleMe = {
  user: {
    id: 'u1',
    email: 'owner@salon.lk',
    fullName: 'Dilani Perera',
    phone: null,
    preferredLocale: null,
    emailVerified: true,
    platformRole: null,
  },
  tenants: [{ id: 't1', name: 'Lotus', slug: 'lotus', roles: ['Business Owner'] }],
  activeTenant: {
    id: 't1',
    name: 'Lotus',
    slug: 'lotus',
    countryCode: 'LK',
    currencyCode: 'LKR',
    timezone: 'Asia/Colombo',
    defaultLocale: 'en-LK',
  },
  permissions: ['dashboard.view', 'settings.view'],
  branchAccess: 'ALL' as const,
  branches: [{ id: 'b1', name: 'Colombo', code: 'COL', timezone: null }],
};
