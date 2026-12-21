import { describe, expect, it } from 'vitest';
import {
  changePercent,
  percentOf,
  profitAndLoss,
  reportInterval,
  reportPeriods,
  staffTotalCost,
  sumProfitAndLossInputs,
  ZERO_PROFIT_AND_LOSS_INPUTS,
} from './finance.js';

describe('report periods', () => {
  it('breaks ranges up to 62 days down by day, longer ones by month', () => {
    expect(reportInterval('2026-12-01', '2026-12-01')).toBe('day');
    expect(reportInterval('2026-11-01', '2027-01-01')).toBe('day'); // 62 days
    expect(reportInterval('2026-11-01', '2027-01-02')).toBe('month');
  });

  it('lists every day of a range', () => {
    expect(reportPeriods('2026-12-30', '2027-01-02', 'day').map((p) => p.key)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('clips the first and last months to the range', () => {
    expect(reportPeriods('2026-11-15', '2027-02-10', 'month')).toEqual([
      { key: '2026-11', from: '2026-11-15', to: '2026-11-30' },
      { key: '2026-12', from: '2026-12-01', to: '2026-12-31' },
      { key: '2027-01', from: '2027-01-01', to: '2027-01-31' },
      { key: '2027-02', from: '2027-02-01', to: '2027-02-10' },
    ]);
  });

  it('knows leap years', () => {
    expect(reportPeriods('2028-02-01', '2028-03-01', 'month')[0]).toEqual({
      key: '2028-02',
      from: '2028-02-01',
      to: '2028-02-29',
    });
  });
});

describe('profit and loss', () => {
  const inputs = {
    netSales: '100000.00',
    refunds: '5000.00',
    serviceCharge: '8000',
    productCost: '12000.00',
    consumablesCost: '3000.50',
    commissions: '9000.00',
    salaries: '40000.00',
    employerContributions: '4800.00',
    expenses: '15000.00',
    stockLosses: '-200.00',
  };

  it('builds revenue, gross profit and net profit exactly', () => {
    const pnl = profitAndLoss(inputs);
    expect(pnl.revenue).toBe('103000.00');
    expect(pnl.costOfSales).toBe('24000.50');
    expect(pnl.grossProfit).toBe('78999.50');
    expect(pnl.operatingExpenses).toBe('59600.00');
    expect(pnl.netProfit).toBe('19399.50');
    expect(pnl.serviceCharge).toBe('8000.00');
  });

  it('can make a loss', () => {
    const pnl = profitAndLoss({ ...ZERO_PROFIT_AND_LOSS_INPUTS, expenses: '2500.00' });
    expect(pnl.revenue).toBe('0.00');
    expect(pnl.netProfit).toBe('-2500.00');
  });

  it('adds periods line by line, so the total equals the sum of the periods', () => {
    const a = { ...inputs };
    const b = { ...inputs, netSales: '0.01', stockLosses: '0.00' };
    const total = profitAndLoss(sumProfitAndLossInputs([a, b]));
    expect(total.netSales).toBe('100000.01');
    expect(total.netProfit).toBe(
      (
        (Number(profitAndLoss(a).netProfit) * 100 + Number(profitAndLoss(b).netProfit) * 100) /
        100
      ).toFixed(2),
    );
  });
});

describe('percentages', () => {
  it('rounds to one decimal, half away from zero', () => {
    expect(percentOf('1', '3')).toBe('33.3');
    expect(percentOf('2', '3')).toBe('66.7');
    expect(percentOf('-1', '8')).toBe('-12.5');
    expect(percentOf('0.05', '1000')).toBe('0.0');
  });

  it('has no percentage of nothing', () => {
    expect(percentOf('10', '0')).toBeNull();
    expect(changePercent('10', '0.00')).toBeNull();
  });

  it('measures change against the earlier figure', () => {
    expect(changePercent('120', '100')).toBe('20.0');
    expect(changePercent('75', '100')).toBe('-25.0');
  });
});

describe('staff cost', () => {
  it('counts commissions, adjustments, salaries and employer contributions, not tips', () => {
    expect(
      staffTotalCost({
        commissions: '1000.00',
        adjustments: '-50.00',
        salaries: '30000.00',
        employerContributions: '3600.00',
      }),
    ).toBe('34550.00');
  });
});
