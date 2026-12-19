import { describe, expect, it } from 'vitest';
import { isReservedSlug, SLUG_MAX_LENGTH, slugCandidate, slugify } from './slug.js';

describe('slugify', () => {
  it('lowercases and dashes words', () => {
    expect(slugify('Lotus Hair & Beauty (Pvt) Ltd')).toBe('lotus-hair-and-beauty-pvt-ltd');
  });

  it('strips accents', () => {
    expect(slugify('Café Belle Époque')).toBe('cafe-belle-epoque');
  });

  it('returns empty for names without Latin letters', () => {
    expect(slugify('සුවඳ සැලෝන්')).toBe('');
  });

  it('stays within the length limit without a trailing dash', () => {
    const slug = slugify(`${'a'.repeat(62)} b`);
    expect(slug.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('slugCandidate', () => {
  it('numbers later attempts', () => {
    expect(slugCandidate('lotus', 1)).toBe('lotus');
    expect(slugCandidate('lotus', 3)).toBe('lotus-3');
  });

  it('keeps numbered candidates within the limit', () => {
    expect(slugCandidate('a'.repeat(63), 12)).toHaveLength(SLUG_MAX_LENGTH);
  });
});

describe('isReservedSlug', () => {
  it('flags platform handles', () => {
    expect(isReservedSlug('admin')).toBe(true);
    expect(isReservedSlug('lotus')).toBe(false);
  });
});
