/**
 * Languages the UI is translated into (docs/14-localization.md). BCP 47 tags.
 * en-LK is the source language; si-LK and ta-LK fall back to it per message.
 */
export const SUPPORTED_LOCALES = ['en-LK', 'si-LK', 'ta-LK'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: SupportedLocale = 'en-LK';

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Password policy shared by the API (authoritative) and the web forms (fast feedback). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Key of the system role that always holds every tenant permission (BR-U7). */
export const OWNER_ROLE_KEY = 'business-owner';
