import { describe, expect, it } from 'vitest';
import {
  commissionReversal,
  type CommissionRuleInput,
  computeCommission,
  computePayslip,
  matchCommissionRule,
  monthRange,
  type PayslipInput,
  ruleSpecificity,
} from './compensation.js';
import { sumMoney } from './pricing.js';

const rule = (overrides: Partial<CommissionRuleInput> = {}): CommissionRuleInput => ({
  id: 'r-default',
  itemType: 'SERVICE',
  employeeId: null,
  serviceId: null,
  categoryId: null,
  calcType: 'PERCENT',
  rate: '10',
  fixedAmount: null,
  tiers: [],
  ...overrides,
});

const line = {
  itemType: 'SERVICE',
  employeeId: 'e1',
  serviceId: 's1',
  categoryId: 'c1',
  quantity: '1',
  netAmount: '2500.00',
};

describe('commission rule matching', () => {
  const everyone = rule({ id: 'a' });
  const category = rule({ id: 'b', categoryId: 'c1' });
  const service = rule({ id: 'c', serviceId: 's1' });
  const person = rule({ id: 'd', employeeId: 'e1' });
  const personCategory = rule({ id: 'e', employeeId: 'e1', categoryId: 'c1' });
  const personService = rule({ id: 'f', employeeId: 'e1', serviceId: 's1' });

  it('ranks person + service > person + category > person > service > category > everyone', () => {
    const order = [personService, personCategory, person, service, category, everyone];
    const scores = order.map(ruleSpecificity);
    expect([...scores].sort((x, y) => y - x)).toEqual(scores);
    for (let i = 0; i < order.length; i++) {
      expect(matchCommissionRule(order.slice(i), line)?.id).toBe(order[i]!.id);
    }
  });

  it('ignores rules for another person, service, category or line type', () => {
    const rules = [
      rule({ id: 'x', employeeId: 'e2' }),
      rule({ id: 'y', serviceId: 's2' }),
      rule({ id: 'z', categoryId: 'c2' }),
      rule({ id: 'w', itemType: 'CUSTOM' }),
    ];
    expect(matchCommissionRule(rules, line)).toBeNull();
    expect(matchCommissionRule([everyone], { ...line, employeeId: null })).toBeNull();
    expect(matchCommissionRule([everyone], { ...line, itemType: 'GIFT_VOUCHER' })).toBeNull();
  });

  it('matches custom items only with CUSTOM rules', () => {
    const custom = { ...line, itemType: 'CUSTOM', serviceId: null, categoryId: null };
    expect(matchCommissionRule([everyone, rule({ id: 'k', itemType: 'CUSTOM' })], custom)?.id).toBe(
      'k',
    );
  });
});

describe('computeCommission', () => {
  it('pays a percentage of the net amount, rounded half-up', () => {
    expect(computeCommission(rule({ rate: '10' }), line)).toEqual({
      amount: '250.00',
      baseAmount: '2500.00',
      effectiveRate: '10.0000',
      tiered: false,
    });
    expect(
      computeCommission(rule({ rate: '12.5' }), { quantity: '1', netAmount: '0.99' }).amount,
    ).toBe('0.12');
    expect(
      computeCommission(rule({ rate: '12.5' }), { quantity: '1', netAmount: '1.00' }).amount,
    ).toBe('0.13');
  });

  it('pays a fixed amount per unit, whatever the price', () => {
    const fixed = rule({ calcType: 'FIXED', rate: null, fixedAmount: '300' });
    expect(computeCommission(fixed, { quantity: '2', netAmount: '0.00' })).toEqual({
      amount: '600.00',
      baseAmount: '0.00',
      effectiveRate: null,
      tiered: false,
    });
    expect(computeCommission(fixed, { quantity: '1.5', netAmount: '10.00' }).amount).toBe('450.00');
  });

  describe('tiers (progressive on month-to-date sales)', () => {
    const tiered = rule({
      rate: '10',
      tiers: [
        { fromAmount: '100000', rate: '12' },
        { fromAmount: '200000', rate: '15' },
      ],
    });

    it('uses the base rate below the first tier', () => {
      const r = computeCommission(tiered, { quantity: '1', netAmount: '5000' }, '10000.00');
      expect(r).toMatchObject({ amount: '500.00', effectiveRate: '10.0000', tiered: false });
    });

    it('splits a sale that crosses a threshold', () => {
      // 98 000 before: 2 000 at 10% + 3 000 at 12%.
      const r = computeCommission(tiered, { quantity: '1', netAmount: '5000' }, '98000.00');
      expect(r).toMatchObject({ amount: '560.00', effectiveRate: '11.2000', tiered: true });
    });

    it('crosses several tiers at once', () => {
      // 0 → 250 000: 100 000 × 10% + 100 000 × 12% + 50 000 × 15%.
      const r = computeCommission(tiered, { quantity: '1', netAmount: '250000' }, '0.00');
      expect(r.amount).toBe('29500.00');
    });

    it('pays the top rate once past every threshold', () => {
      const r = computeCommission(tiered, { quantity: '1', netAmount: '1000' }, '300000.00');
      expect(r).toMatchObject({ amount: '150.00', effectiveRate: '15.0000', tiered: true });
    });

    it('treats refunds that took the month below zero as below the first tier', () => {
      const r = computeCommission(tiered, { quantity: '1', netAmount: '1000' }, '-500.00');
      expect(r.amount).toBe('100.00');
    });

    it('earns the same in total whether sales come at once or in parts', () => {
      const once = computeCommission(tiered, { quantity: '1', netAmount: '210000' }, '0.00');
      let before = '0.00';
      const parts: string[] = [];
      for (const net of ['70000.00', '70000.00', '70000.00']) {
        parts.push(computeCommission(tiered, { quantity: '1', netAmount: net }, before).amount);
        before = sumMoney([before, net]);
      }
      expect(sumMoney(parts)).toBe(once.amount);
    });
  });
});

describe('commissionReversal', () => {
  it('takes back the whole commission on a full refund', () => {
    expect(commissionReversal('250.00', '2500.00', '0.00', '0.00', '2500.00')).toEqual({
      amount: '-250.00',
      baseAmount: '-2500.00',
    });
  });

  it('adds up exactly over several partial refunds', () => {
    const earned = '100.01';
    const base = '1000.03';
    const first = commissionReversal(earned, base, '0.00', '0.00', '333.33');
    const second = commissionReversal(earned, base, first.amount.slice(1), '333.33', '333.33');
    const third = commissionReversal(
      earned,
      base,
      sumMoney([first.amount, second.amount]).slice(1),
      '666.66',
      '333.37',
    );
    expect(sumMoney([first.amount, second.amount, third.amount])).toBe('-100.01');
    expect(sumMoney([first.baseAmount, second.baseAmount, third.baseAmount])).toBe('-1000.03');
  });

  it('never takes back more than was credited allows', () => {
    expect(commissionReversal('50.00', '500.00', '50.00', '500.00', '10.00')).toEqual({
      amount: '0.00',
      baseAmount: '0.00',
    });
  });
});

describe('computePayslip', () => {
  const base: PayslipInput = {
    basicSalary: '60000',
    structureItems: [
      { type: 'EARNING', name: 'Cost of living', amount: '10000', statutory: true },
      { type: 'EARNING', name: 'Transport', amount: '5000', statutory: false },
      { type: 'DEDUCTION', name: 'Welfare society', amount: '500', statutory: false },
    ],
    commission: '12000',
    tips: '1500',
    manualItems: [],
    statutoryApplies: true,
    contributions: [
      {
        id: 'epf8',
        name: 'EPF (employee 8%)',
        kind: 'EMPLOYEE_DEDUCTION',
        rate: '8',
        includesCommission: false,
      },
      {
        id: 'epf12',
        name: 'EPF (employer 12%)',
        kind: 'EMPLOYER_CONTRIBUTION',
        rate: '12',
        includesCommission: false,
      },
      {
        id: 'etf3',
        name: 'ETF (employer 3%)',
        kind: 'EMPLOYER_CONTRIBUTION',
        rate: '3',
        includesCommission: false,
      },
    ],
    advances: [],
  };

  it('adds earnings, takes statutory and recurring deductions, and records employer contributions', () => {
    const slip = computePayslip(base);
    expect(slip.statutoryEarnings).toBe('70000.00');
    expect(slip.grossPay).toBe('88500.00'); // 60 000 + 10 000 + 5 000 + 12 000 + 1 500
    expect(slip.totalDeductions).toBe('6100.00'); // EPF 5 600 + welfare 500
    expect(slip.employerContributions).toBe('10500.00'); // 8 400 + 2 100
    expect(slip.netPay).toBe('82400.00');
    expect(slip.lines.find((l) => l.contributionRuleId === 'epf8')).toMatchObject({
      amount: '5600.00',
      baseAmount: '70000.00',
      rate: '8',
    });
  });

  it('counts commission as statutory earnings only for rules that include it', () => {
    const slip = computePayslip({
      ...base,
      contributions: [{ ...base.contributions[0]!, includesCommission: true }],
    });
    expect(slip.lines.find((l) => l.category === 'STATUTORY')?.amount).toBe('6560.00'); // 8% of 82 000
  });

  it('skips statutory contributions for people they do not apply to', () => {
    const slip = computePayslip({ ...base, statutoryApplies: false });
    expect(slip.lines.some((l) => l.category === 'STATUTORY')).toBe(false);
    expect(slip.employerContributions).toBe('0.00');
  });

  it('turns negative commission (refunds after a payout) into a clawback deduction', () => {
    const slip = computePayslip({ ...base, commission: '-800', tips: '0' });
    expect(slip.lines.find((l) => l.category === 'COMMISSION')).toMatchObject({
      type: 'DEDUCTION',
      amount: '800.00',
    });
  });

  it('recovers advances in installments, oldest first, never below zero net pay', () => {
    const slip = computePayslip({
      ...base,
      advances: [
        { id: 'a1', outstanding: '20000', installment: '5000' },
        { id: 'a2', outstanding: '3000', installment: null },
      ],
    });
    const recoveries = slip.lines.filter((l) => l.category === 'ADVANCE');
    expect(recoveries.map((l) => [l.advanceId, l.amount])).toEqual([
      ['a1', '5000.00'],
      ['a2', '3000.00'],
    ]);

    const small = computePayslip({
      ...base,
      basicSalary: '0',
      structureItems: [],
      commission: '1000',
      tips: '0',
      advances: [{ id: 'a1', outstanding: '20000', installment: null }],
    });
    expect(small.netPay).toBe('0.00');
    expect(small.lines.find((l) => l.category === 'ADVANCE')?.amount).toBe('1000.00');
  });

  it('includes manual earnings and deductions, statutory when flagged', () => {
    const slip = computePayslip({
      ...base,
      contributions: [base.contributions[0]!],
      manualItems: [
        { id: 'm1', type: 'EARNING', name: 'Overtime', amount: '5000', statutory: true },
        { id: 'm2', type: 'DEDUCTION', name: 'Uniform', amount: '1000', statutory: false },
      ],
    });
    expect(slip.statutoryEarnings).toBe('75000.00');
    expect(slip.lines.find((l) => l.manualItemId === 'm2')?.type).toBe('DEDUCTION');
  });
});

describe('monthRange', () => {
  it('gives the first and last day, leap years included', () => {
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(monthRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(() => monthRange('2026-13')).toThrow();
  });
});
