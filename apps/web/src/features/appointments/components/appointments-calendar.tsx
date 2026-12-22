'use client';

import { addDays, localDate, minutesToTime, startOfWeek, zonedTimeToUtc } from '@salon/shared';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  ListChecks,
  MapPin,
  Plus,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { errorMessage } from '@/lib/form-errors';
import { useWorkingBranch } from '@/lib/session';
import { cn } from '@/lib/utils';
import { usePermission } from '@/stores/session-store';
import { useCalendar, useRescheduleAppointment } from '../api/use-appointments';
import { AppointmentSheet } from './appointment-sheet';
import { type BookingDefaults, BookingSheet } from './booking-sheet';
import { DayView, type MoveRequest } from './day-view';
import { WeekView } from './week-view';

type View = 'day' | 'week';
const OVERRIDABLE = new Set(['BRANCH_CLOSED', 'OUTSIDE_BUSINESS_HOURS', 'EMPLOYEE_NOT_WORKING']);

/** Appointments: the front-desk calendar for the branch chosen in the header. */
export function AppointmentsCalendar() {
  const branch = useWorkingBranch();
  if (!branch) {
    return (
      <div className="space-y-6">
        <PageHeader title="Appointments" />
        <EmptyState
          icon={MapPin}
          title="No branch to show"
          description="You don't have access to any branch yet."
        />
      </div>
    );
  }
  return (
    <Calendar
      key={branch.id}
      branchId={branch.id}
      branchName={branch.name}
      timeZone={branch.timezone}
    />
  );
}

function Calendar({
  branchId,
  branchName,
  timeZone,
}: {
  branchId: string;
  branchName: string;
  timeZone: string;
}) {
  const locale = useLocale();
  const canCreate = usePermission('appointments.create');
  const canSeeWaitlist = usePermission('appointments.view');
  const canUpdate = usePermission('appointments.update');
  const today = localDate(new Date(), timeZone);
  const [view, setView] = useState<View>('day');
  const [date, setDate] = useState(today);
  const weekStart = startOfWeek(date);
  const range =
    view === 'day' ? { from: date, to: date } : { from: weekStart, to: addDays(weekStart, 6) };
  const calendar = useCalendar({ branchId, ...range });
  const tz = calendar.data?.timezone ?? timeZone;

  const [booking, setBooking] = useState<BookingDefaults | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [move, setMove] = useState<MoveRequest | null>(null);
  const reschedule = useRescheduleAppointment();

  const step = view === 'day' ? 1 : 7;
  const title = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    ...(view === 'day'
      ? { weekday: 'long', day: 'numeric', month: 'long' }
      : { month: 'long', year: 'numeric' }),
  }).format(new Date(`${view === 'day' ? date : weekStart}T00:00:00Z`));

  const confirmMove = (m: MoveRequest, allowOutsideAvailability = false) => {
    const lineStart = new Date(m.line.startsAt).getTime();
    const target = zonedTimeToUtc(date, m.lineStartMinute, tz).getTime();
    const startsAt = new Date(
      new Date(m.appointment.startsAt).getTime() + (target - lineStart),
    ).toISOString();
    reschedule.mutate(
      {
        id: m.appointment.id,
        expectedUpdatedAt: m.appointment.updatedAt,
        startsAt,
        ...(m.employeeId !== m.line.employeeId
          ? { lineId: m.line.id, employeeId: m.employeeId }
          : {}),
        allowOutsideAvailability,
      },
      {
        onSuccess: () => toast.success('Appointment moved'),
        onError: (error) => {
          const reason = error instanceof ApiError ? error.reason : undefined;
          toast.error(errorMessage(error), {
            ...(reason && OVERRIDABLE.has(reason)
              ? { action: { label: 'Move anyway', onClick: () => confirmMove(m, true) } }
              : {}),
          });
        },
      },
    );
  };

  const moveTarget = move && calendar.data?.employees.find((e) => e.id === move.employeeId);
  const moveWho =
    move?.appointment.customer?.fullName ?? move?.appointment.guestName ?? 'the guest';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Appointments"
        description={branchName}
        actions={
          <>
            {canSeeWaitlist && (
              <Button variant="outline" asChild>
                <Link href="/appointments/waitlist">
                  <ListChecks aria-hidden />
                  Waitlist
                </Link>
              </Button>
            )}
            {canCreate && (
              <>
                <Button variant="outline" onClick={() => setBooking({ date: today, walkIn: true })}>
                  <DoorOpen aria-hidden />
                  Walk-in
                </Button>
                <Button onClick={() => setBooking({ date: date < today ? today : date })}>
                  <Plus aria-hidden />
                  New booking
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={view === 'day' ? 'Previous day' : 'Previous week'}
          onClick={() => setDate(addDays(date, -step))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setDate(today)}
          disabled={date === today}
        >
          Today
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={view === 'day' ? 'Next day' : 'Next week'}
          onClick={() => setDate(addDays(date, step))}
        >
          <ChevronRight />
        </Button>
        <h2 className="mx-1 text-base font-semibold">{title}</h2>
        <Input
          type="date"
          aria-label="Go to date"
          className="h-8 w-auto"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        <div role="group" aria-label="View" className="ml-auto inline-flex rounded-md border p-0.5">
          {(['day', 'week'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                'h-7 rounded px-3 text-sm font-medium capitalize',
                view === v
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent',
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {calendar.isError ? (
        <QueryError error={calendar.error} onRetry={() => void calendar.refetch()} />
      ) : !calendar.data ? (
        <Skeleton className="h-[32rem] w-full" />
      ) : view === 'week' ? (
        <WeekView
          weekStart={weekStart}
          data={calendar.data}
          locale={locale}
          onDay={(d) => {
            setDate(d);
            setView('day');
          }}
          onOpen={setOpenId}
        />
      ) : calendar.data.employees.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="Nobody takes bookings here yet"
          description="Add staff and their working hours under Staff to see them on the calendar."
        />
      ) : (
        <DayView
          date={date}
          data={calendar.data}
          canCreate={canCreate}
          canMove={canUpdate}
          onSlot={(employeeId, minute) => setBooking({ date, minute, employeeId })}
          onOpen={setOpenId}
          onMove={setMove}
        />
      )}

      {calendar.data && (
        <>
          <BookingSheet
            open={booking !== null}
            onClose={() => setBooking(null)}
            branchId={branchId}
            timeZone={tz}
            employees={calendar.data.employees}
            defaults={booking}
          />
          <AppointmentSheet
            appointmentId={openId}
            timeZone={tz}
            employees={calendar.data.employees}
            onClose={() => setOpenId(null)}
          />
        </>
      )}
      <ConfirmDialog
        open={move !== null}
        onOpenChange={(open) => !open && setMove(null)}
        title="Move this appointment?"
        description={
          move
            ? `${moveWho}: ${move.line.serviceName} to ${minutesToTime(move.lineStartMinute)}${
                moveTarget && move.employeeId !== move.line.employeeId
                  ? ` with ${moveTarget.fullName}`
                  : ''
              }${move.appointment.lines.length > 1 ? '. The other services move by the same amount.' : '.'}`
            : ''
        }
        confirmLabel="Move"
        onConfirm={() => move && confirmMove(move)}
      />
    </div>
  );
}
