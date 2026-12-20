import {
  type Interval,
  isoWeekday,
  mergeIntervals,
  overlaps,
  subtractIntervals,
  zonedTimeToUtc,
} from '@salon/shared';

/** A roster rule as stored (dates as `YYYY-MM-DD`). */
export interface ShiftRuleInput {
  branchId: string;
  weekday: number | null;
  date: string | null;
  startMinute: number;
  endMinute: number;
}

export interface WorkingDay {
  date: string;
  /** Working time at the branch, leave taken out. */
  working: Interval[];
  /** Leave overlaps time the person would otherwise work there. */
  onLeave: boolean;
}

/**
 * When one employee works at `branchId` on `date` (docs/06, employee_shifts):
 *
 *  1. Dated rules for that date, if any, replace every weekly rule that day
 *     (at every branch: "on the 24th she covers the Kandy branch").
 *  2. Otherwise the weekly rules for the date's weekday apply.
 *  3. Only rules at `branchId` count; times are wall-clock in `timeZone`.
 *  4. Leave is cut out.
 */
export function workingDay(
  date: string,
  branchId: string,
  timeZone: string,
  rules: readonly ShiftRuleInput[],
  leave: readonly Interval[],
): WorkingDay {
  const dated = rules.filter((r) => r.date === date);
  const weekday = isoWeekday(date);
  const applicable = (dated.length ? dated : rules.filter((r) => r.weekday === weekday)).filter(
    (r) => r.branchId === branchId,
  );
  const scheduled = mergeIntervals(
    applicable.map((r) => ({
      start: zonedTimeToUtc(date, r.startMinute, timeZone),
      end: zonedTimeToUtc(date, r.endMinute, timeZone),
    })),
  );
  return {
    date,
    working: subtractIntervals(scheduled, leave),
    onLeave: scheduled.some((s) => leave.some((l) => overlaps(s, l))),
  };
}

/** 422-worthy problems in a set of rules for one day or one weekday: overlaps. */
export function overlappingRules(
  rules: readonly Pick<ShiftRuleInput, 'startMinute' | 'endMinute'>[],
): boolean {
  const sorted = [...rules].sort((a, b) => a.startMinute - b.startMinute);
  return sorted.some((rule, i) => i > 0 && rule.startMinute < sorted[i - 1]!.endMinute);
}
