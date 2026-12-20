import { type CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js/min';

/**
 * Phone numbers (docs/14-localization.md): stored in E.164, typed in local
 * formats ("077 123 4567", "0771234567") and read in the business's country
 * by default. Shared so the web form and the API normalise identically.
 */

/** E.164: "+" then 7–15 digits, no leading zero. */
export const E164_PATTERN = /^\+[1-9]\d{6,14}$/;

/**
 * `input` in E.164, reading national numbers as numbers of `defaultCountry`
 * (ISO 3166-1 alpha-2, the business's country). Null when it isn't a valid
 * phone number.
 */
export function normalizePhone(input: string, defaultCountry: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parsed = parsePhoneNumberFromString(trimmed, defaultCountry.toUpperCase() as CountryCode);
  return parsed?.isValid() ? parsed.number : null;
}

/** National format for numbers of `country` ("077 123 4567"), international otherwise. */
export function formatPhone(e164: string, country: string): string {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return e164;
  return parsed.country === country.toUpperCase()
    ? parsed.formatNational()
    : parsed.formatInternational();
}

/**
 * Digits to look for in stored E.164 numbers when someone searches by a full
 * or partial phone number at the front desk. A national trunk prefix ("0")
 * is dropped, so "0771" finds "+94771…". Null when the input isn't phone-like
 * or has fewer than 3 digits.
 */
export function phoneSearchDigits(input: string, defaultCountry: string): string | null {
  const trimmed = input.trim();
  if (!/^\+?[\d\s()./-]+$/.test(trimmed)) return null;
  const full = normalizePhone(trimmed, defaultCountry);
  if (full) return full.slice(1);
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 3) return null;
  return trimmed.startsWith('+') ? digits : digits.replace(/^0+/, '');
}
