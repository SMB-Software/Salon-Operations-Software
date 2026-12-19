'use client';

import { NextIntlClientProvider } from 'next-intl';
import { useEffect, useMemo } from 'react';
import { useSessionStore } from '@/stores/session-store';
import { messagesFor, resolveLocale } from './messages';

/**
 * Chooses the UI language on the client from the session: the user's own
 * preference, else the business default, else en-LK. The session is only
 * known in the browser (memory-only tokens), so the prerendered shell uses
 * en-LK and switches after sign-in.
 */
export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const locale = useSessionStore((s) =>
    resolveLocale(s.me?.user.preferredLocale, s.me?.activeTenant?.defaultLocale),
  );
  const timeZone = useSessionStore((s) => s.me?.activeTenant?.timezone ?? 'Asia/Colombo');
  const messages = useMemo(() => messagesFor(locale), [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone={timeZone}>
      {children}
    </NextIntlClientProvider>
  );
}
