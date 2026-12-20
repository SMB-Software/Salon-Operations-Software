'use client';

import {
  addDays,
  type CalendarResponse,
  localDate,
  minutesToTime,
  toZonedParts,
} from '@salon/shared';
import { cn } from '@/lib/utils';
import { BLOCK_CLASS } from './appointment-status';

/** Week view: each day's appointments in order; tap a day to open it. */
export function WeekView({
  weekStart,
  data,
  locale,
  onDay,
  onOpen,
}: {
  weekStart: string;
  data: CalendarResponse;
  locale: string;
  onDay: (date: string) => void;
  onOpen: (appointmentId: string) => void;
}) {
  const tz = data.timezone;
  const today = localDate(new Date(), tz);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const label = (date: string) =>
    new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));

  return (
    <div className="grid gap-3 md:grid-cols-7">
      {days.map((date) => {
        const list = data.appointments
          .filter((a) => toZonedParts(new Date(a.startsAt), tz).date === date)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        const closed = data.closures.includes(date);
        return (
          <section
            key={date}
            aria-label={label(date)}
            className="min-w-0 rounded-xl border bg-card"
          >
            <button
              type="button"
              onClick={() => onDay(date)}
              className={cn(
                'flex w-full items-center justify-between border-b px-3 py-2 text-left text-sm font-medium hover:bg-accent',
                date === today && 'text-primary',
              )}
            >
              <span>{label(date)}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {closed ? 'Closed' : list.length || ''}
              </span>
            </button>
            <ul className="space-y-1.5 p-2">
              {list.length === 0 && (
                <li className="px-1 py-2 text-xs text-muted-foreground">Nothing booked</li>
              )}
              {list.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(a.id)}
                    className={cn(
                      'w-full rounded-md border px-2 py-1.5 text-left text-xs hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none',
                      BLOCK_CLASS[a.status],
                    )}
                  >
                    <span className="block font-medium tabular-nums">
                      {minutesToTime(toZonedParts(new Date(a.startsAt), tz).minute)}{' '}
                      {a.customer?.fullName ?? a.guestName ?? 'Guest'}
                    </span>
                    <span className="block truncate opacity-80">
                      {a.lines.map((l) => `${l.serviceName} (${l.employeeName})`).join(', ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
