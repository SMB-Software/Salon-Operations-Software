/**
 * Wall-clock time in a business's timezone, without a date library.
 *
 * The API stores instants (UTC `timestamptz`); opening hours, shifts and
 * "today" are wall-clock times in the branch timezone (docs/14-localization.md).
 * These helpers convert between the two with `Intl`, so the API and the web
 * app agree on every boundary, including half-hour offsets (Asia/Colombo,
 * UTC+05:30) and daylight-saving changes elsewhere.
 *
 * Conventions:
 *  - a local date is a `YYYY-MM-DD` string;
 *  - a time of day is minutes after local midnight (0–1440);
 *  - weekdays are ISO: 1 = Monday … 7 = Sunday.
 */

export const MINUTES_PER_DAY = 1440;
export const LOCAL_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** A half-open interval of instants [start, end). */
export interface Interval {
  start: Date;
  end: Date;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function isLocalDate(value: unknown): value is string {
  if (typeof value !== 'string' || !LOCAL_DATE_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClock(instant: Date, timeZone: string): WallClock {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const part of formatterFor(timeZone).formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year!,
    month: parts.month!,
    day: parts.day!,
    hour: parts.hour!,
    minute: parts.minute!,
    second: parts.second!,
  };
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds (Colombo: +5.5 h). */
export function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - (instant.getTime() - instant.getUTCMilliseconds());
}

function parseLocalDate(date: string): [number, number, number] {
  if (!isLocalDate(date)) throw new RangeError(`Invalid local date: ${date}`);
  return date.split('-').map(Number) as [number, number, number];
}

/**
 * The instant at which the wall clock in `timeZone` shows `date` + `minuteOfDay`
 * (`minuteOfDay` may be 1440: the next midnight).
 *
 * Daylight-saving edges follow the usual "compatible" rule: a wall time that
 * happens twice (clocks go back) resolves to the earlier instant; a wall time
 * that never happens (clocks go forward) is shifted forward by the gap.
 */
export function zonedTimeToUtc(date: string, minuteOfDay: number, timeZone: string): Date {
  const [y, m, d] = parseLocalDate(date);
  const naive = Date.UTC(y, m - 1, d, 0, minuteOfDay);
  // At most one offset change happens within a day of any instant, so the
  // offsets a day either side are the only ones that can apply.
  const before = naive - timeZoneOffsetMs(new Date(naive - 86_400_000), timeZone);
  const after = naive - timeZoneOffsetMs(new Date(naive + 86_400_000), timeZone);
  const matches = [before, after].filter((candidate) => {
    const w = wallClock(new Date(candidate), timeZone);
    return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) === naive;
  });
  return new Date(matches.length ? Math.min(...matches) : before);
}

export interface ZonedParts {
  /** Local date, `YYYY-MM-DD`. */
  date: string;
  /** Minutes after local midnight. */
  minute: number;
  /** ISO weekday, 1 = Monday … 7 = Sunday. */
  weekday: number;
}

export function toZonedParts(instant: Date, timeZone: string): ZonedParts {
  const w = wallClock(instant, timeZone);
  const date = `${w.year}-${pad(w.month)}-${pad(w.day)}`;
  return { date, minute: w.hour * 60 + w.minute, weekday: isoWeekday(date) };
}

/** The local date of `instant` in `timeZone` ("today" there). */
export function localDate(instant: Date, timeZone: string): string {
  return toZonedParts(instant, timeZone).date;
}

/** [local midnight, next local midnight) of `date`, as instants. */
export function localDayInterval(date: string, timeZone: string): Interval {
  return {
    start: zonedTimeToUtc(date, 0, timeZone),
    end: zonedTimeToUtc(addDays(date, 1), 0, timeZone),
  };
}

export function isoWeekday(date: string): number {
  const [y, m, d] = parseLocalDate(date);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parseLocalDate(date);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parseLocalDate(from);
  const [y2, m2, d2] = parseLocalDate(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** The first day of the week containing `date`, for a week starting on `weekStartsOn`. */
export function startOfWeek(date: string, weekStartsOn = 1): string {
  const back = (isoWeekday(date) - weekStartsOn + 7) % 7;
  return addDays(date, -back);
}

/** 570 → "09:30". */
export function minutesToTime(minuteOfDay: number): string {
  return `${pad(Math.floor(minuteOfDay / 60))}:${pad(minuteOfDay % 60)}`;
}

/** "09:30" → 570; null for anything that isn't HH:MM between 00:00 and 24:00. */
export function timeToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-4]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes <= MINUTES_PER_DAY ? minutes : null;
}

// --- Interval arithmetic --------------------------------------------------------

export const overlaps = (a: Interval, b: Interval): boolean => a.start < b.end && b.start < a.end;

export const contains = (outer: Interval, inner: Interval): boolean =>
  outer.start <= inner.start && inner.end <= outer.end;

/** Sorted, non-overlapping union of `intervals` (touching intervals merge). */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals
    .filter((i) => i.start < i.end)
    .map((i) => ({ start: i.start, end: i.end }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const out: Interval[] = [];
  for (const next of sorted) {
    const last = out.at(-1);
    if (last && next.start <= last.end) {
      if (next.end > last.end) last.end = next.end;
    } else {
      out.push(next);
    }
  }
  return out;
}

/** `from` with every part covered by `remove` cut out. */
export function subtractIntervals(
  from: readonly Interval[],
  remove: readonly Interval[],
): Interval[] {
  let pieces = mergeIntervals(from);
  for (const cut of mergeIntervals(remove)) {
    const next: Interval[] = [];
    for (const piece of pieces) {
      if (!overlaps(piece, cut)) {
        next.push(piece);
        continue;
      }
      if (piece.start < cut.start) next.push({ start: piece.start, end: cut.start });
      if (cut.end < piece.end) next.push({ start: cut.end, end: piece.end });
    }
    pieces = next;
  }
  return pieces;
}

/** Parts covered by both lists. */
export function intersectIntervals(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const x of mergeIntervals(a)) {
    for (const y of mergeIntervals(b)) {
      const start = x.start > y.start ? x.start : y.start;
      const end = x.end < y.end ? x.end : y.end;
      if (start < end) out.push({ start, end });
    }
  }
  return mergeIntervals(out);
}

const pad = (n: number): string => String(n).padStart(2, '0');
