import { describe, expect, it } from 'vitest';
import { compactNumber, niceTicks } from './scale';

describe('chart scale', () => {
  it('steps by 1, 2 or 5 × 10ⁿ from zero to past the maximum', () => {
    expect(niceTicks(0, 12_800)).toEqual([0, 5000, 10000, 15000]);
    expect(niceTicks(0, 95)).toEqual([0, 50, 100]);
    expect(niceTicks(0, 7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(0, 0)).toEqual([0]);
  });

  it('runs below zero for a loss', () => {
    expect(niceTicks(-3000, 8000)).toEqual([-5000, 0, 5000, 10000]);
  });

  it('writes small numbers in full and large ones compactly', () => {
    expect(compactNumber(5000, 'en')).toBe('5,000');
    expect(compactNumber(15_000, 'en')).toBe('15K');
    expect(compactNumber(1_500_000, 'en')).toBe('1.5M');
  });
});
