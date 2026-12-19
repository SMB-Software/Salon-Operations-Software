import { DEFAULT_LOCALE, isSupportedLocale, type SupportedLocale } from '@salon/shared';
import enLK from './messages/en-LK.json';
import siLK from './messages/si-LK.json';
import taLK from './messages/ta-LK.json';

export type Messages = typeof enLK;

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/**
 * Sinhala and Tamil catalogues start empty and are filled by translators;
 * until then each missing string falls back to English (en-LK), so a partial
 * translation never shows message keys to users.
 */
const catalogues: Record<SupportedLocale, DeepPartial<Messages>> = {
  'en-LK': enLK,
  'si-LK': siLK,
  'ta-LK': taLK,
};

export function messagesFor(locale: SupportedLocale): Messages {
  return deepMerge(enLK, catalogues[locale]);
}

/** The user's language, else the business default, else en-LK. */
export function resolveLocale(...candidates: (string | null | undefined)[]): SupportedLocale {
  return (
    candidates.find((c): c is SupportedLocale => !!c && isSupportedLocale(c)) ?? DEFAULT_LOCALE
  );
}

function deepMerge<T extends Record<string, unknown>>(base: T, override: DeepPartial<T>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = out[key];
    out[key] =
      value && typeof value === 'object' && current && typeof current === 'object'
        ? deepMerge(current as Record<string, unknown>, value as Record<string, unknown>)
        : value;
  }
  return out as T;
}
