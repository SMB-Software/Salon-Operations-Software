import { describe, expect, it } from 'vitest';
import {
  addMonths,
  coversDate,
  maxPointsPayment,
  membershipEndsOn,
  packageExpiresOn,
  pointsEarned,
  pointsForAmount,
  pointsToReverse,
  pointsValue,
} from './benefits.js';

describe('loyalty points', () => {
  it('earns one point per full amount spent', () => {
    expect(pointsEarned('2499.99', '100')).toBe(24);
    expect(pointsEarned('2500', '100')).toBe(25);
    expect(pointsEarned('0', '100')).toBe(0);
    expect(pointsEarned('-50', '100')).toBe(0);
    expect(pointsEarned('99.99', '100')).toBe(0);
    expect(pointsEarned('10', '0.25')).toBe(40);
  });

  it('converts points and money exactly', () => {
    expect(pointsValue(150, '1')).toBe('150.00');
    expect(pointsValue(3, '0.25')).toBe('0.75');
    expect(pointsForAmount('150.00', '1')).toBe(150);
    expect(pointsForAmount('0.75', '0.25')).toBe(3);
    expect(pointsForAmount('0.80', '0.25')).toBeNull();
    expect(pointsForAmount('10', '0')).toBeNull();
  });

  it('caps a points payment at what is due, in whole points', () => {
    expect(maxPointsPayment(500, '1', '320.50')).toEqual({ points: 320, amount: '320.00' });
    expect(maxPointsPayment(100, '1', '320.50')).toEqual({ points: 100, amount: '100.00' });
    expect(maxPointsPayment(0, '1', '320')).toEqual({ points: 0, amount: '0.00' });
    expect(maxPointsPayment(10, '2.5', '6')).toEqual({ points: 2, amount: '5.00' });
  });

  it('takes back points in proportion, adding up to exactly what was earned', () => {
    // 37 points on 3700: three partial refunds of 1000, 1000 and 1700.
    const first = pointsToReverse(37, '3700', '0', '1000');
    const second = pointsToReverse(37, '3700', '1000', '1000');
    const third = pointsToReverse(37, '3700', '2000', '1700');
    expect(first + second + third).toBe(37);
    expect(first).toBe(10);
    expect(pointsToReverse(37, '3700', '0', '3700')).toBe(37);
    // Never more than the sale, never for nothing earned.
    expect(pointsToReverse(37, '3700', '3000', '5000')).toBe(7); // all that was left
    expect(pointsToReverse(0, '3700', '0', '1000')).toBe(0);
    expect(pointsToReverse(5, '0', '0', '1000')).toBe(0);
  });
});

describe('validity dates', () => {
  it('adds calendar months, clamping to the end of the month', () => {
    expect(addMonths('2026-01-15', 1)).toBe('2026-02-15');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-12-20', 12)).toBe('2027-12-20');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(() => addMonths('2026-02-30', 1)).toThrow(RangeError);
  });

  it('ends a membership the day before the same date months later', () => {
    expect(membershipEndsOn('2026-01-15', 1)).toBe('2026-02-14');
    expect(membershipEndsOn('2026-12-01', 12)).toBe('2027-11-30');
    expect(membershipEndsOn('2026-01-31', 1)).toBe('2026-02-27');
  });

  it('counts the day of purchase in a package validity', () => {
    expect(packageExpiresOn('2026-12-20', 1)).toBe('2026-12-20');
    expect(packageExpiresOn('2026-12-20', 90)).toBe('2027-03-19');
    expect(packageExpiresOn('2026-12-20', null)).toBeNull();
  });

  it('checks whether a window covers a day', () => {
    expect(coversDate('2026-12-20', '2026-12-01', '2026-12-31')).toBe(true);
    expect(coversDate('2026-12-20', '2026-12-21', '2026-12-31')).toBe(false);
    expect(coversDate('2027-01-01', '2026-12-01', '2026-12-31')).toBe(false);
    expect(coversDate('2099-01-01', '2026-12-01', null)).toBe(true);
  });
});
