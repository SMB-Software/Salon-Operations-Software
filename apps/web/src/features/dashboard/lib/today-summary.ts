import type { Appointment, AppointmentStatus, CalendarResponse } from '@salon/shared';

/** Statuses that no longer take a chair: left out of counts and value. */
const DROPPED: ReadonlySet<AppointmentStatus> = new Set(['CANCELLED', 'NO_SHOW']);
/** The client is in the salon. */
const IN_SALON: ReadonlySet<AppointmentStatus> = new Set(['CHECKED_IN', 'IN_SERVICE']);

/** One branch's calendar feed for its own local today (`from = to = today`). */
export interface BranchDay {
  calendar: CalendarResponse;
  today: string;
}

export interface TodaySummary {
  /** Appointments still on the books today (not cancelled, not no-show). */
  booked: number;
  completed: number;
  inSalon: number;
  /** Booked and not started yet. */
  toCome: number;
  /** Cancellations and no-shows today. */
  dropped: number;
  /** Sum of booked service prices, as a number in major units. */
  bookedValue: number;
  /** People with working time today. */
  rostered: number;
  /** People whose working time includes `now`. */
  onShiftNow: number;
  /** The rest of today, in salon first, then by start time. */
  schedule: Appointment[];
  /** Every branch in view is closed today. */
  closed: boolean;
}

/**
 * Today's figures across one or more branches (the header's branch, or all of
 * them). `now` is passed in so the result is testable and stays consistent
 * within a render.
 */
export function summariseToday(days: readonly BranchDay[], now: Date): TodaySummary {
  const at = now.getTime();
  const all = days.flatMap((d) => d.calendar.appointments);
  const employees = days.flatMap((d) => d.calendar.employees);
  const active = all.filter((a) => !DROPPED.has(a.status));
  const isOver = (a: Appointment) => a.status === 'COMPLETED';
  const rank = (a: Appointment) => (IN_SALON.has(a.status) ? 0 : 1);

  // Money stays a decimal string from the API; summing in cents avoids float drift.
  const cents = active.reduce((sum, a) => sum + Math.round(Number(a.total) * 100), 0);

  return {
    booked: active.length,
    completed: active.filter(isOver).length,
    inSalon: active.filter((a) => IN_SALON.has(a.status)).length,
    toCome: active.filter((a) => !isOver(a) && !IN_SALON.has(a.status)).length,
    dropped: all.length - active.length,
    bookedValue: cents / 100,
    rostered: employees.filter((e) => e.working.length > 0).length,
    onShiftNow: employees.filter((e) =>
      e.working.some((w) => Date.parse(w.startsAt) <= at && at < Date.parse(w.endsAt)),
    ).length,
    schedule: active
      .filter((a) => !isOver(a))
      .sort((a, b) => rank(a) - rank(b) || a.startsAt.localeCompare(b.startsAt)),
    closed: days.length > 0 && days.every((d) => d.calendar.closures.includes(d.today)),
  };
}
