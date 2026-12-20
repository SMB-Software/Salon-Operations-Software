import { workingDay, overlappingRules, type ShiftRuleInput } from './roster.js';

const COLOMBO = 'Asia/Colombo';
const A = 'branch-a';
const B = 'branch-b';
const weekly = (weekday: number, start: number, end: number, branchId = A): ShiftRuleInput => ({
  branchId,
  weekday,
  date: null,
  startMinute: start,
  endMinute: end,
});
const dated = (date: string, start: number, end: number, branchId = A): ShiftRuleInput => ({
  branchId,
  weekday: null,
  date,
  startMinute: start,
  endMinute: end,
});
const iso = (d: { start: Date; end: Date }) => [d.start.toISOString(), d.end.toISOString()];

describe('workingDay', () => {
  // 2026-12-21 is a Monday.
  it('turns weekly rules into instants in the branch timezone', () => {
    const day = workingDay('2026-12-21', A, COLOMBO, [weekly(1, 540, 1080)], []);
    expect(day.working.map(iso)).toEqual([
      ['2026-12-21T03:30:00.000Z', '2026-12-21T12:30:00.000Z'],
    ]);
    expect(day.onLeave).toBe(false);
  });

  it('supports split shifts and ignores other weekdays and branches', () => {
    const rules = [
      weekly(1, 540, 720),
      weekly(1, 780, 1080),
      weekly(2, 540, 1080),
      weekly(1, 600, 700, B),
    ];
    const day = workingDay('2026-12-21', A, COLOMBO, rules, []);
    expect(day.working).toHaveLength(2);
  });

  it('lets a dated rule replace the weekly pattern, at every branch', () => {
    const rules = [weekly(1, 540, 1080), dated('2026-12-21', 600, 900, B)];
    expect(workingDay('2026-12-21', A, COLOMBO, rules, []).working).toEqual([]);
    expect(workingDay('2026-12-21', B, COLOMBO, rules, []).working.map(iso)).toEqual([
      ['2026-12-21T04:30:00.000Z', '2026-12-21T09:30:00.000Z'],
    ]);
    // The next Monday is back to normal.
    expect(workingDay('2026-12-28', A, COLOMBO, rules, []).working).toHaveLength(1);
  });

  it('cuts out leave and reports it', () => {
    const leave = [
      { start: new Date('2026-12-21T06:30:00Z'), end: new Date('2026-12-21T08:30:00Z') },
    ];
    const day = workingDay('2026-12-21', A, COLOMBO, [weekly(1, 540, 1080)], leave);
    expect(day.onLeave).toBe(true);
    expect(day.working.map(iso)).toEqual([
      ['2026-12-21T03:30:00.000Z', '2026-12-21T06:30:00.000Z'],
      ['2026-12-21T08:30:00.000Z', '2026-12-21T12:30:00.000Z'],
    ]);
  });

  it('treats a full-day leave as no working time', () => {
    const leave = [
      { start: new Date('2026-12-20T18:30:00Z'), end: new Date('2026-12-21T18:30:00Z') },
    ];
    const day = workingDay('2026-12-21', A, COLOMBO, [weekly(1, 540, 1080)], leave);
    expect(day).toMatchObject({ working: [], onLeave: true });
  });

  it('keeps wall-clock hours across a daylight-saving change', () => {
    // Sunday 29 March 2026: London moves to BST; 09:00 local is 08:00Z.
    const day = workingDay('2026-03-29', A, 'Europe/London', [weekly(7, 540, 1020)], []);
    expect(day.working.map(iso)).toEqual([
      ['2026-03-29T08:00:00.000Z', '2026-03-29T16:00:00.000Z'],
    ]);
  });
});

describe('overlappingRules', () => {
  it('detects overlapping times but allows back-to-back', () => {
    expect(
      overlappingRules([
        { startMinute: 540, endMinute: 720 },
        { startMinute: 720, endMinute: 900 },
      ]),
    ).toBe(false);
    expect(
      overlappingRules([
        { startMinute: 540, endMinute: 730 },
        { startMinute: 720, endMinute: 900 },
      ]),
    ).toBe(true);
  });
});
