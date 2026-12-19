import { E164_PATTERN, lowerTrim, trimToNull, upperTrim } from './transforms.js';

const run = (fn: (p: never) => unknown, value: unknown) => fn({ value } as never);

describe('DTO transforms', () => {
  it('normalises strings', () => {
    expect(run(lowerTrim, '  Owner@Salon.LK ')).toBe('owner@salon.lk');
    expect(run(upperTrim, ' col07 ')).toBe('COL07');
    expect(run(trimToNull, '   ')).toBeNull();
    expect(run(trimToNull, ' x ')).toBe('x');
  });

  it('leaves non-strings for validators to reject', () => {
    expect(run(lowerTrim, 42)).toBe(42);
    expect(run(trimToNull, null)).toBeNull();
  });

  it('accepts E.164 numbers only', () => {
    expect(E164_PATTERN.test('+94771234567')).toBe(true);
    expect(E164_PATTERN.test('0771234567')).toBe(false);
    expect(E164_PATTERN.test('+0771234567')).toBe(false);
  });
});
