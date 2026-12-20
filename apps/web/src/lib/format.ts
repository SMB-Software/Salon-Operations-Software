/**
 * Locale-aware formatting. Currency, locale and timezone always come from the
 * tenant (Phase 1: the session), never from constants. See docs/14-localization.md.
 */
export interface FormatContext {
  locale: string; // BCP 47, e.g. "en-LK", "si-LK", "ta-LK"
  currency: string; // ISO 4217, e.g. "LKR"
  timeZone: string; // IANA, e.g. "Asia/Colombo"
}

/** Money arrives from the API as a decimal string; format without float maths on input. */
export function formatMoney(
  amount: string | number,
  ctx: FormatContext,
  options: { wholeUnits?: boolean } = {},
): string {
  return new Intl.NumberFormat(ctx.locale, {
    style: 'currency',
    currency: ctx.currency,
    currencyDisplay: 'narrowSymbol',
    // Headline figures (KPI tiles) drop the cents.
    ...(options.wholeUnits ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
  }).format(typeof amount === 'string' ? Number(amount) : amount);
}

export function formatDateTime(
  iso: string | Date,
  ctx: Pick<FormatContext, 'locale' | 'timeZone'>,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  return new Intl.DateTimeFormat(ctx.locale, { ...options, timeZone: ctx.timeZone }).format(
    typeof iso === 'string' ? new Date(iso) : iso,
  );
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}
