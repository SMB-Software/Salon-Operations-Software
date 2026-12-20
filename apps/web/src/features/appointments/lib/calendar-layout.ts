import {
  type Appointment,
  type AppointmentLine,
  type BusinessHours,
  isoWeekday,
  type TimeRange,
  toZonedParts,
  zonedTimeToUtc,
} from '@salon/shared';

/**
 * Pure geometry for the day calendar: which hours to show, where a line sits,
 * how overlapping lines share a column and where a drag lands. Kept free of
 * React so it can be unit-tested (docs/15 Phase 2: calendar).
 */

/** The calendar grid step: bookings snap to quarter hours. */
export const SLOT_MINUTES = 15;
/** Height of one minute in the day view (a quarter hour is 24px: a comfortable touch target). */
export const PX_PER_MINUTE = 1.6;

const DEFAULT_OPEN = 8 * 60;
const DEFAULT_CLOSE = 20 * 60;

export interface DayWindow {
  startMinute: number;
  endMinute: number;
}

/**
 * The time span the day view shows: opening hours of that weekday, widened to
 * whole hours and to anything booked or rostered outside them, so nothing is
 * ever off-screen. Without opening hours: 08:00–20:00.
 */
export function dayWindow(
  date: string,
  timeZone: string,
  hours: readonly BusinessHours[],
  ranges: readonly TimeRange[],
): DayWindow {
  const weekday = isoWeekday(date);
  const open = hours.filter((h) => h.weekday === weekday);
  let start = open.length ? Math.min(...open.map((h) => h.openMinute)) : DEFAULT_OPEN;
  let end = open.length ? Math.max(...open.map((h) => h.closeMinute)) : DEFAULT_CLOSE;
  for (const range of ranges) {
    const span = minutesOnDate(range, date, timeZone);
    if (!span) continue;
    start = Math.min(start, span.start);
    end = Math.max(end, span.end);
  }
  return {
    startMinute: Math.max(0, Math.floor(start / 60) * 60),
    endMinute: Math.min(24 * 60, Math.ceil(end / 60) * 60),
  };
}

/** The part of `range` that falls on local `date`, in minutes after midnight. */
export function minutesOnDate(
  range: TimeRange,
  date: string,
  timeZone: string,
): { start: number; end: number } | null {
  const dayStart = zonedTimeToUtc(date, 0, timeZone).getTime();
  const dayEnd = zonedTimeToUtc(date, 24 * 60, timeZone).getTime();
  const start = Math.max(new Date(range.startsAt).getTime(), dayStart);
  const end = Math.min(new Date(range.endsAt).getTime(), dayEnd);
  if (end <= start) return null;
  const toMinute = (ms: number) =>
    ms >= dayEnd ? 24 * 60 : toZonedParts(new Date(ms), timeZone).minute;
  return { start: toMinute(start), end: toMinute(end) };
}

export interface PlacedLine {
  appointment: Appointment;
  line: AppointmentLine;
  /** px from the top of the grid. */
  top: number;
  height: number;
  /** Side-by-side position when lines overlap: lane index and lane count. */
  lane: number;
  lanes: number;
}

/**
 * Places the lines of one staff column. Lines that overlap (a cancelled
 * booking under a new one, or one booked outside the rules) share the width.
 */
export function layoutColumn(
  entries: readonly { appointment: Appointment; line: AppointmentLine }[],
  date: string,
  timeZone: string,
  window: DayWindow,
): PlacedLine[] {
  const spans = entries
    .map((entry) => ({ entry, span: minutesOnDate(entry.line, date, timeZone) }))
    .filter((e): e is { entry: (typeof entries)[number]; span: { start: number; end: number } } =>
      Boolean(e.span),
    )
    .sort((a, b) => a.span.start - b.span.start || b.span.end - a.span.end);

  const placed: PlacedLine[] = [];
  let cluster: { item: PlacedLine; end: number }[] = [];
  let clusterEnd = -1;
  const closeCluster = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.item.lane + 1));
    for (const c of cluster) c.item.lanes = lanes;
    cluster = [];
  };

  for (const { entry, span } of spans) {
    if (span.start >= clusterEnd) closeCluster();
    const taken = new Set(cluster.filter((c) => c.end > span.start).map((c) => c.item.lane));
    let lane = 0;
    while (taken.has(lane)) lane += 1;
    const item: PlacedLine = {
      ...entry,
      top: (span.start - window.startMinute) * PX_PER_MINUTE,
      height: Math.max((span.end - span.start) * PX_PER_MINUTE, SLOT_MINUTES * PX_PER_MINUTE),
      lane,
      lanes: 1,
    };
    placed.push(item);
    cluster.push({ item, end: span.end });
    clusterEnd = Math.max(clusterEnd, span.end);
  }
  closeCluster();
  return placed;
}

/** Rounds to the grid step. */
export const snap = (minute: number): number => Math.round(minute / SLOT_MINUTES) * SLOT_MINUTES;

/** The minute of day under a pointer `offsetPx` from the top of the grid, snapped. */
export function minuteAt(offsetPx: number, window: DayWindow): number {
  const minute = snap(window.startMinute + offsetPx / PX_PER_MINUTE);
  return Math.min(Math.max(minute, window.startMinute), window.endMinute - SLOT_MINUTES);
}

/**
 * Where a dragged line lands: its new start, keeping the pointer's offset
 * inside the block (grab the middle of a block and it moves by the middle).
 */
export function dropStart(
  lineStartMinute: number,
  grabMinute: number,
  dropMinute: number,
  window: DayWindow,
): number {
  const start = snap(lineStartMinute + (dropMinute - grabMinute));
  return Math.min(Math.max(start, window.startMinute), window.endMinute - SLOT_MINUTES);
}

/** Hour marks for the grid's time axis. */
export function hourMarks(window: DayWindow): number[] {
  const marks: number[] = [];
  for (let m = window.startMinute; m < window.endMinute; m += 60) marks.push(m);
  return marks;
}

/** Working ranges as minute spans on `date` (shaded as available in a column). */
export function workingSpans(
  working: readonly TimeRange[],
  date: string,
  timeZone: string,
): { start: number; end: number }[] {
  return working
    .map((range) => minutesOnDate(range, date, timeZone))
    .filter((s): s is { start: number; end: number } => s !== null);
}
