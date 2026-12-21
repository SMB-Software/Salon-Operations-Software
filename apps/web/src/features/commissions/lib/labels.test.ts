import type { CommissionRule } from '@salon/shared';
import { describe, expect, it } from 'vitest';
import { shiftMonth } from '@/components/shared/month-picker';
import { ruleRate, ruleTarget } from './labels';

const rule = (patch: Partial<CommissionRule>): CommissionRule => ({
  id: 'r1',
  name: 'Rule',
  itemType: 'SERVICE',
  employee: null,
  service: null,
  category: null,
  calcType: 'PERCENT',
  rate: '10.0000',
  fixedAmount: null,
  tiers: [],
  isActive: true,
  specificity: 0,
  createdAt: '',
  updatedAt: '',
  ...patch,
});
const money = (amount: string) => `LKR ${amount}`;

describe('commission rule labels', () => {
  it('describes what a rule applies to', () => {
    expect(ruleTarget(rule({}))).toBe('All services');
    expect(ruleTarget(rule({ category: { id: 'c', name: 'Hair' } }))).toBe('Hair (category)');
    expect(
      ruleTarget(
        rule({ service: { id: 's', name: 'Colour' }, employee: { id: 'e', fullName: 'Nimal' } }),
      ),
    ).toBe('Colour · Nimal');
    expect(ruleTarget(rule({ itemType: 'CUSTOM' }))).toBe('Custom items');
    expect(ruleTarget(rule({ itemType: 'PRODUCT' }))).toBe('Products');
  });

  it('describes rates, fixed amounts and tiers', () => {
    expect(ruleRate(rule({}), money)).toBe('10%');
    expect(ruleRate(rule({ calcType: 'FIXED', rate: null, fixedAmount: '500.00' }), money)).toBe(
      'LKR 500.00 each',
    );
    expect(ruleRate(rule({ tiers: [{ fromAmount: '100000.00', rate: '12.0000' }] }), money)).toBe(
      '10% → 12% from LKR 100000.00',
    );
  });
});

describe('shiftMonth', () => {
  it('moves across year ends', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-05', 0)).toBe('2026-05');
  });
});
