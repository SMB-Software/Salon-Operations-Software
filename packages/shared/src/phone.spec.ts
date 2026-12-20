import { describe, expect, it } from 'vitest';
import { formatPhone, normalizePhone, phoneSearchDigits } from './phone.js';

describe('normalizePhone', () => {
  it('reads Sri Lankan local formats as LK numbers', () => {
    expect(normalizePhone('077 123 4567', 'LK')).toBe('+94771234567');
    expect(normalizePhone('0771234567', 'LK')).toBe('+94771234567');
    expect(normalizePhone('011-234-5678', 'LK')).toBe('+94112345678');
  });

  it('keeps international numbers whatever the default country', () => {
    expect(normalizePhone('+44 20 7946 0958', 'LK')).toBe('+442079460958');
    expect(normalizePhone('+94771234567', 'GB')).toBe('+94771234567');
  });

  it('rejects things that are not phone numbers', () => {
    expect(normalizePhone('12', 'LK')).toBeNull();
    expect(normalizePhone('hello', 'LK')).toBeNull();
    expect(normalizePhone('   ', 'LK')).toBeNull();
  });
});

describe('formatPhone', () => {
  it('shows local numbers in national format and others internationally', () => {
    expect(formatPhone('+94771234567', 'LK')).toBe('077 123 4567');
    expect(formatPhone('+442079460958', 'LK')).toBe('+44 20 7946 0958');
  });
});

describe('phoneSearchDigits', () => {
  it('normalises full numbers and partial numbers for lookup', () => {
    expect(phoneSearchDigits('077 123 4567', 'LK')).toBe('94771234567');
    expect(phoneSearchDigits('0771', 'LK')).toBe('771');
    expect(phoneSearchDigits('4567', 'LK')).toBe('4567');
  });

  it('ignores names and very short input', () => {
    expect(phoneSearchDigits('Nimali', 'LK')).toBeNull();
    expect(phoneSearchDigits('07', 'LK')).toBeNull();
  });
});
