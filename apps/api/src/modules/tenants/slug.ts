/**
 * Business slugs: lowercase URL handles (future booking pages / subdomains).
 */

export const SLUG_MAX_LENGTH = 63;

/** Handles we keep for the platform's own pages and subdomains. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'app',
  'auth',
  'billing',
  'book',
  'booking',
  'dashboard',
  'docs',
  'help',
  'login',
  'mail',
  'platform',
  'salon',
  'settings',
  'sign-in',
  'sign-up',
  'static',
  'status',
  'support',
  'www',
]);

/**
 * "Lotus Hair & Beauty (Pvt) Ltd" → "lotus-hair-beauty-pvt-ltd". Names in
 * scripts without a Latin transliteration (Sinhala, Tamil) produce "", which
 * the caller replaces with a fallback.
 */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/^-+|-+$/g, '');
}

export const isReservedSlug = (slug: string): boolean => RESERVED_SLUGS.has(slug);

/** `base`, then `base-2`, `base-3`… kept within the length limit. */
export function slugCandidate(base: string, attempt: number): string {
  if (attempt <= 1) return base;
  const suffix = `-${attempt}`;
  return `${base.slice(0, SLUG_MAX_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
}
