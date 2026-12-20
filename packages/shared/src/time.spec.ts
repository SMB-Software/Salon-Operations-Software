import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  isLocalDate,
  isoWeekday,
  localDate,
  localDayInterval,
  mergeIntervals,
  minutesToTime,
  startOfWeek,
  subtractIntervals,
  intersectIntervals,
  timeToMinutes,
  toZonedParts,
  zonedTimeToUtc,
} from './time.js';

const at = (iso: string) => new Date(iso);
const iv = (start: string, end: string) => ({ start: at(start), end: at(end) });

describe('zonedTimeToUtc', () => {
  it('handles the half-hour offset of Asia/Colombo (UTC+05:30)', () => {
    expect(zonedTimeToUtc('2026-12-20', 9 * 60, 'Asia/Colombo').toISOString()).toBe(
      '2026-12-20T03:30:00.000Z',
    );
    // Local midnight is the previous UTC day.
    expect(zonedTimeToUtc('2026-12-20', 0, 'Asia/Colombo').toISOString()).toBe(
      '2026-12-19T18:30:00.000Z',
    );
  });

  it('handles quarter-hour offsets (Asia/Kathmandu, UTC+05:45)', () => {
    expect(zonedTimeToUtc('2026-06-01', 10 * 60, 'Asia/Kathmandu').toISOString()).toBe(
      '2026-06-01T04:15:00.000Z',
    );
  });

  it('treats minute 1440 as the next local midnight', () => {
    expect(zonedTimeToUtc('2026-12-31', 1440, 'Asia/Colombo').toISOString()).toBe(
      zonedTimeToUtc('2027-01-01', 0, 'Asia/Colombo').toISOString(),
    );
  });

  it('shifts a time skipped by daylight saving forward (Europe/London, 29 Mar 2026)', () => {
    // 01:00 → 02:00 local; 01:30 never happens and becomes 02:30 BST.
    expect(zonedTimeToUtc('2026-03-29', 90, 'Europe/London').toISOString()).toBe(
      '2026-03-29T01:30:00.000Z',
    );
    expect(zonedTimeToUtc('2026-03-29', 3 * 60, 'Europe/London').toISOString()).toBe(
      '2026-03-29T02:00:00.000Z',
    );
  });

  it('resolves a repeated time to its first occurrence (Europe/London, 25 Oct 2026)', () => {
    // 02:00 BST → 01:00 GMT; 01:30 happens at 00:30Z and again at 01:30Z.
    expect(zonedTimeToUtc('2026-10-25', 90, 'Europe/London').toISOString()).toBe(
      '2026-10-25T00:30:00.000Z',
    );
  });

  it('round-trips through toZonedParts', () => {
    for (const tz of ['Asia/Colombo', 'America/New_York', 'Pacific/Chatham', 'UTC']) {
      const instant = zonedTimeToUtc('2026-07-15', 17 * 60 + 45, tz);
      expect(toZonedParts(instant, tz)).toEqual({ date: '2026-07-15', minute: 1065, weekday: 3 });
    }
  });
});

describe('local days', () => {
  it('computes "today" in the business timezone, not UTC', () => {
    // 20:00Z on the 19th is already 01:30 on the 20th in Colombo.
    expect(localDate(at('2026-12-19T20:00:00Z'), 'Asia/Colombo')).toBe('2026-12-20');
    expect(localDate(at('2026-12-19T20:00:00Z'), 'UTC')).toBe('2026-12-19');
  });

  it('gives 23- and 25-hour days across daylight-saving changes', () => {
    const spring = localDayInterval('2026-03-29', 'Europe/London');
    const autumn = localDayInterval('2026-10-25', 'Europe/London');
    expect((spring.end.getTime() - spring.start.getTime()) / 3_600_000).toBe(23);
    expect((autumn.end.getTime() - autumn.start.getTime()) / 3_600_000).toBe(25);
  });

  it('does calendar arithmetic on local dates', () => {
    expect(isoWeekday('2026-12-20')).toBe(7); // Sunday
    expect(isoWeekday('2026-12-21')).toBe(1);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2026-12-20', '2027-01-03')).toBe(14);
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14');
    expect(startOfWeek('2026-12-20', 7)).toBe('2026-12-20');
  });

  it('validates local dates strictly', () => {
    expect(isLocalDate('2026-02-28')).toBe(true);
    expect(isLocalDate('2026-02-29')).toBe(false);
    expect(isLocalDate('2026-2-1')).toBe(false);
    expect(isLocalDate(20261220)).toBe(false);
  });

  it('converts times of day', () => {
    expect(minutesToTime(570)).toBe('09:30');
    expect(timeToMinutes('09:30')).toBe(570);
    expect(timeToMinutes('24:00')).toBe(1440);
    expect(timeToMinutes('24:30')).toBeNull();
    expect(timeToMinutes('9:30')).toBeNull();
  });
});

describe('interval arithmetic', () => {
  it('merges overlapping and touching intervals', () => {
    expect(
      mergeIntervals([
        iv('2026-01-01T10:00Z', '2026-01-01T11:00Z'),
        iv('2026-01-01T09:00Z', '2026-01-01T10:00Z'),
        iv('2026-01-01T12:00Z', '2026-01-01T13:00Z'),
      ]),
    ).toEqual([
      iv('2026-01-01T09:00Z', '2026-01-01T11:00Z'),
      iv('2026-01-01T12:00Z', '2026-01-01T13:00Z'),
    ]);
  });

  it('subtracts busy time from working time', () => {
    expect(
      subtractIntervals(
        [iv('2026-01-01T09:00Z', '2026-01-01T17:00Z')],
        [
          iv('2026-01-01T12:00Z', '2026-01-01T13:00Z'),
          iv('2026-01-01T16:30Z', '2026-01-01T18:00Z'),
        ],
      ),
    ).toEqual([
      iv('2026-01-01T09:00Z', '2026-01-01T12:00Z'),
      iv('2026-01-01T13:00Z', '2026-01-01T16:30Z'),
    ]);
  });

  it('intersects shifts with opening hours', () => {
    expect(
      intersectIntervals(
        [iv('2026-01-01T08:00Z', '2026-01-01T14:00Z')],
        [iv('2026-01-01T09:00Z', '2026-01-01T18:00Z')],
      ),
    ).toEqual([iv('2026-01-01T09:00Z', '2026-01-01T14:00Z')]);
  });
});
