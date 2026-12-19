import { lockoutMinutes, normaliseEmail } from './identity.service.js';

describe('lockoutMinutes', () => {
  it('does not lock below the threshold', () => {
    expect(lockoutMinutes(4, 5)).toBe(0);
  });

  it('doubles from one minute and caps at fifteen', () => {
    expect([5, 6, 7, 8, 9, 10, 30].map((n) => lockoutMinutes(n, 5))).toEqual([
      1, 2, 4, 8, 15, 15, 15,
    ]);
  });
});

describe('normaliseEmail', () => {
  it('trims and lowercases', () => {
    expect(normaliseEmail('  Owner@Salon.LK ')).toBe('owner@salon.lk');
  });
});
