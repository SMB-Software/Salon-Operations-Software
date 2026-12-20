'use client';

import {
  type Appointment,
  type AppointmentLine,
  type CalendarResponse,
  EDITABLE_STATUSES,
  localDate,
  minutesToTime,
  toZonedParts,
} from '@salon/shared';
import { useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import {
  dayWindow,
  dropStart,
  hourMarks,
  layoutColumn,
  minuteAt,
  minutesOnDate,
  PX_PER_MINUTE,
  SLOT_MINUTES,
  workingSpans,
} from '../lib/calendar-layout';
import { BLOCK_CLASS } from './appointment-status';

export interface MoveRequest {
  appointment: Appointment;
  line: AppointmentLine;
  /** Column the line was dropped in. */
  employeeId: string;
  /** New start of the dragged line, minute of day. */
  lineStartMinute: number;
}

interface Drag {
  pointerId: number;
  appointment: Appointment;
  line: AppointmentLine;
  lineStart: number;
  duration: number;
  grabMinute: number;
  x: number;
  y: number;
  moved: boolean;
}

/**
 * Day view: one column per person, a 15-minute grid, their working time
 * shaded in, appointments placed by time. Tap empty time to book there; drag
 * a block (mouse, pen or finger) to move it, also to another person.
 */
export function DayView({
  date,
  data,
  canCreate,
  canMove,
  onSlot,
  onOpen,
  onMove,
}: {
  date: string;
  data: CalendarResponse;
  canCreate: boolean;
  canMove: boolean;
  onSlot: (employeeId: string, minute: number) => void;
  onOpen: (appointmentId: string) => void;
  onMove: (move: MoveRequest) => void;
}) {
  const tz = data.timezone;
  const closed = data.closures.includes(date);
  const view = useMemo(
    () =>
      dayWindow(date, tz, data.businessHours, [
        ...data.appointments.flatMap((a) => a.lines),
        ...data.employees.flatMap((e) => e.working),
      ]),
    [date, tz, data],
  );
  const height = (view.endMinute - view.startMinute) * PX_PER_MINUTE;
  const marks = hourMarks(view);

  const columns = useMemo(
    () =>
      data.employees.map((employee) => ({
        employee,
        working: workingSpans(employee.working, date, tz),
        placed: layoutColumn(
          data.appointments.flatMap((appointment) =>
            appointment.lines
              .filter((line) => line.employeeId === employee.id)
              .map((line) => ({ appointment, line })),
          ),
          date,
          tz,
          view,
        ),
      })),
    [data, date, tz, view],
  );

  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{
    employeeId: string;
    start: number;
    duration: number;
  } | null>(null);
  const nowMinute = localDate(new Date(), tz) === date ? toZonedParts(new Date(), tz).minute : null;

  const columnAt = (x: number, y: number) => {
    const el = document
      .elementsFromPoint(x, y)
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && Boolean(node.dataset.employeeColumn),
      );
    return el
      ? { employeeId: el.dataset.employeeColumn!, top: el.getBoundingClientRect().top }
      : null;
  };

  const onPointerDown = (
    e: React.PointerEvent,
    appointment: Appointment,
    line: AppointmentLine,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const span = minutesOnDate(line, date, tz);
    const column = columnAt(e.clientX, e.clientY);
    if (!span || !column) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointerId: e.pointerId,
      appointment,
      line,
      lineStart: span.start,
      duration: span.end - span.start,
      grabMinute: view.startMinute + (e.clientY - column.top) / PX_PER_MINUTE,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.moved = true;
    const column = columnAt(e.clientX, e.clientY);
    if (!column) return;
    const dropMinute = view.startMinute + (e.clientY - column.top) / PX_PER_MINUTE;
    setPreview({
      employeeId: column.employeeId,
      start: dropStart(d.lineStart, d.grabMinute, dropMinute, view),
      duration: d.duration,
    });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    const target = preview;
    setPreview(null);
    if (!d.moved) {
      onOpen(d.appointment.id);
      return;
    }
    if (target && (target.start !== d.lineStart || target.employeeId !== d.line.employeeId)) {
      onMove({
        appointment: d.appointment,
        line: d.line,
        employeeId: target.employeeId,
        lineStartMinute: target.start,
      });
    }
  };

  if (data.employees.length === 0) return null;

  return (
    <div
      className="overflow-auto rounded-xl border bg-card"
      style={{ maxHeight: 'calc(100dvh - 15rem)' }}
    >
      {closed && (
        <p className="sticky left-0 border-b bg-warning/15 px-4 py-2 text-sm">
          The branch is closed on this day. Bookings need “Book anyway”.
        </p>
      )}
      <div
        className="grid min-w-max"
        style={{ gridTemplateColumns: `4rem repeat(${columns.length}, minmax(9.5rem, 1fr))` }}
      >
        {/* Header row */}
        <div className="sticky top-0 left-0 z-30 border-b bg-card" />
        {columns.map(({ employee }) => (
          <div
            key={employee.id}
            className="sticky top-0 z-20 truncate border-b border-l bg-card px-3 py-2 text-sm font-medium"
          >
            {employee.fullName}
          </div>
        ))}

        {/* Time axis */}
        <div className="sticky left-0 z-10 bg-card" style={{ height }}>
          {marks.map((m) => (
            <div
              key={m}
              className="absolute right-2 -translate-y-2 text-xs text-muted-foreground tabular-nums"
              style={{ top: (m - view.startMinute) * PX_PER_MINUTE }}
            >
              {minutesToTime(m)}
            </div>
          ))}
        </div>

        {columns.map(({ employee, working, placed }) => (
          <div
            key={employee.id}
            data-employee-column={employee.id}
            role="group"
            aria-label={`${employee.fullName}'s day`}
            className={cn('relative border-l bg-muted/50', canCreate && 'cursor-cell')}
            style={{ height }}
            onClick={(e) => {
              if (!canCreate || e.target !== e.currentTarget) return;
              const rect = e.currentTarget.getBoundingClientRect();
              onSlot(employee.id, minuteAt(e.clientY - rect.top, view));
            }}
          >
            {working.map((w) => (
              <div
                key={w.start}
                aria-hidden
                className="pointer-events-none absolute inset-x-0 bg-card"
                style={{
                  top: (Math.max(w.start, view.startMinute) - view.startMinute) * PX_PER_MINUTE,
                  height:
                    (Math.min(w.end, view.endMinute) - Math.max(w.start, view.startMinute)) *
                    PX_PER_MINUTE,
                }}
              />
            ))}
            {marks.map((m) => (
              <div
                key={m}
                aria-hidden
                className="pointer-events-none absolute inset-x-0 border-t border-border/70"
                style={{ top: (m - view.startMinute) * PX_PER_MINUTE }}
              >
                <div
                  className="border-t border-dashed border-border/40"
                  style={{ marginTop: 30 * PX_PER_MINUTE }}
                />
              </div>
            ))}
            {nowMinute !== null && nowMinute >= view.startMinute && nowMinute <= view.endMinute && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-destructive"
                style={{ top: (nowMinute - view.startMinute) * PX_PER_MINUTE }}
              />
            )}

            {placed.map(({ appointment, line, top, height: h, lane, lanes }) => {
              const movable = canMove && EDITABLE_STATUSES.includes(appointment.status);
              const who = appointment.customer?.fullName ?? appointment.guestName ?? 'Guest';
              const span = minutesOnDate(line, date, tz)!;
              return (
                <button
                  key={line.id}
                  type="button"
                  data-appointment={appointment.id}
                  aria-label={`${minutesToTime(span.start)} ${who}, ${line.serviceName}`}
                  className={cn(
                    'absolute z-[5] overflow-hidden rounded-md border px-2 py-1 text-left text-xs shadow-xs transition-shadow hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none',
                    BLOCK_CLASS[appointment.status],
                    movable && 'cursor-grab touch-none active:cursor-grabbing',
                  )}
                  style={{
                    top: top + 1,
                    height: h - 2,
                    left: `calc(${(lane / lanes) * 100}% + 2px)`,
                    width: `calc(${100 / lanes}% - 4px)`,
                  }}
                  onPointerDown={movable ? (e) => onPointerDown(e, appointment, line) : undefined}
                  onPointerMove={movable ? onPointerMove : undefined}
                  onPointerUp={movable ? onPointerUp : undefined}
                  onPointerCancel={() => {
                    drag.current = null;
                    setPreview(null);
                  }}
                  onClick={movable ? undefined : () => onOpen(appointment.id)}
                  onKeyDown={(e) => {
                    if (movable && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onOpen(appointment.id);
                    }
                  }}
                >
                  <span className="block font-medium tabular-nums">
                    {minutesToTime(span.start)} {who}
                  </span>
                  {h > 32 && <span className="block truncate opacity-80">{line.serviceName}</span>}
                  {h > 52 && appointment.customer?.allergies && (
                    <span className="block truncate font-medium">⚠ Allergies</span>
                  )}
                </button>
              );
            })}

            {preview?.employeeId === employee.id && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-1 z-20 rounded-md border-2 border-dashed border-primary bg-primary/10 px-2 py-1 text-xs font-medium tabular-nums"
                style={{
                  top: (preview.start - view.startMinute) * PX_PER_MINUTE,
                  height: Math.max(preview.duration, SLOT_MINUTES) * PX_PER_MINUTE,
                }}
              >
                {minutesToTime(preview.start)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
