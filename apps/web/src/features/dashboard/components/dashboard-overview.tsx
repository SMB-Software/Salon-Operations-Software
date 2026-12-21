'use client';

import { localDate, zonedTimeToUtc } from '@salon/shared';
import type { Appointment, BranchOption } from '@salon/shared';
import {
  Banknote,
  CalendarCheck,
  CalendarDays,
  CalendarOff,
  CircleAlert,
  MapPin,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { AppointmentStatusBadge } from '@/features/appointments/components/appointment-status';
import { useDashboardSummary } from '@/features/reports/api/use-reports';
import { formatDateTime, formatMoney, type FormatContext } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { usePermission, useSessionStore } from '@/stores/session-store';
import { useBranchesToday, useNewClientCount, useNow } from '../api/use-dashboard';
import { summariseToday, type TodaySummary } from '../lib/today-summary';
import { BusinessOverview } from './business-overview';
import { SystemStatusCard } from './system-status-card';

/** Rows shown on the dashboard; the calendar has the rest. */
const SCHEDULE_ROWS = 8;
const EMPTY: readonly BranchOption[] = [];

/**
 * Dashboard: today at the branch chosen in the header, or across every branch
 * the user can access when "All branches" is selected. Each tile shows only
 * when the role can read its source (appointments, clients, staff), so nobody
 * sees an empty tile they could never fill.
 */
export function DashboardOverview() {
  const branches = useSessionStore((s) => s.me?.branches ?? EMPTY);
  const selected = useSessionStore((s) => s.branchId);
  const format = useFormatContext();
  const now = useNow();

  const inView = selected ? branches.filter((b) => b.id === selected) : branches;
  if (inView.length === 0) {
    return (
      <div className="space-y-8">
        <PageHeader title="Dashboard" />
        <EmptyState
          icon={MapPin}
          title="No branch to show"
          description="You don't have access to any branch yet."
        />
      </div>
    );
  }

  const single = inView.length === 1 ? inView[0] : undefined;
  const ctx: FormatContext = single?.timezone ? { ...format, timeZone: single.timezone } : format;
  const dateLabel = formatDateTime(now, ctx, { weekday: 'long', day: 'numeric', month: 'long' });
  const where = single ? `at ${single.name}` : `across ${inView.length} branches`;

  return (
    <div className="space-y-8">
      <PageHeader title="Dashboard" description={`${dateLabel} ${where}`} />
      <Today key={inView.map((b) => b.id).join()} branches={inView} now={now} ctx={ctx} />
    </div>
  );
}

function Today({
  branches,
  now,
  ctx,
}: {
  branches: readonly BranchOption[];
  now: Date;
  ctx: FormatContext;
}) {
  const canViewAll = usePermission('appointments.view');
  const canViewOwn = usePermission('appointments.view-own');
  const canViewClients = usePermission('customers.view');
  const canViewStaff = usePermission('employees.view');
  const canViewSales = usePermission('reports.view');
  const canViewFinance = usePermission('reports.financial.view');
  const canViewStock = usePermission('inventory.view');
  const canSeeSchedule = canViewAll || canViewOwn;

  // Each branch's own "today", in its own time zone.
  const days = branches.map((b) => ({
    id: b.id,
    today: localDate(now, b.timezone ?? ctx.timeZone),
  }));
  const feed = useBranchesToday(days, { calendars: canSeeSchedule, attendance: canViewStaff });

  const today = localDate(now, ctx.timeZone);
  const monthStart = zonedTimeToUtc(`${today.slice(0, 7)}-01`, 0, ctx.timeZone).toISOString();
  const newClients = useNewClientCount(monthStart, canViewClients);
  // Sales, profit and stock in one call; the API fills only what the role may see.
  const overview = useDashboardSummary(
    branches.length === 1 ? branches[0]!.id : null,
    canViewSales || canViewFinance || canViewStock,
  );
  const takings = overview.data?.sales?.today;

  const summary = feed.calendars
    ? summariseToday(
        feed.calendars.map((calendar, i) => ({ calendar, today: days[i]!.today })),
        now,
      )
    : null;
  const branchName = branches.length > 1 ? new Map(branches.map((b) => [b.id, b.name])) : null;

  const monthLabel = formatDateTime(monthStart, ctx, { day: 'numeric', month: 'long' });
  const tiles = [
    canSeeSchedule && (
      <StatCard
        key="appointments"
        label={canViewAll ? "Today's appointments" : 'Your appointments today'}
        icon={CalendarCheck}
        value={summary ? String(summary.booked) : null}
        hint={summary ? appointmentsHint(summary) : undefined}
      />
    ),
    canViewAll && (
      <StatCard
        key="value"
        label="Booked today"
        icon={Wallet}
        value={summary ? formatMoney(summary.bookedValue, ctx, { wholeUnits: true }) : null}
        hint="Service prices of today's bookings"
      />
    ),
    canViewSales && (
      <StatCard
        key="takings"
        label="Takings today"
        icon={Banknote}
        value={takings ? formatMoney(takings.collected, ctx, { wholeUnits: true }) : null}
        hint={
          takings
            ? `${takings.invoiceCount} invoices · net sales ${formatMoney(takings.netSales, ctx, { wholeUnits: true })}`
            : undefined
        }
      />
    ),
    canViewClients && (
      <StatCard
        key="clients"
        label="New clients this month"
        icon={UserPlus}
        value={newClients.data === undefined ? null : String(newClients.data)}
        hint={`Added since ${monthLabel}, all branches`}
      />
    ),
    canViewAll && (
      <StatCard
        key="staff"
        label="Staff on shift now"
        icon={Users}
        value={summary ? String(summary.onShiftNow) : null}
        hint={summary ? staffHint(summary, feed.clockedIn) : undefined}
      />
    ),
  ].filter(Boolean);

  return (
    <>
      {tiles.length > 0 && (
        <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {tiles}
        </section>
      )}

      {overview.data && <BusinessOverview summary={overview.data} ctx={ctx} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{canViewAll ? "Today's schedule" : 'Your schedule today'}</CardTitle>
            <CardDescription>Clients in the salon first, then who is next.</CardDescription>
            {canSeeSchedule && (
              <CardAction>
                <Button asChild variant="outline" size="sm">
                  <Link href="/appointments">Open calendar</Link>
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            {!canSeeSchedule ? (
              <EmptyState
                icon={CalendarDays}
                title="Not available to you"
                description="Your role doesn't include appointments."
              />
            ) : feed.calendarError ? (
              <QueryError error={feed.calendarError} onRetry={feed.retry} />
            ) : !summary ? (
              <div className="space-y-3" aria-busy="true">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : (
              <Schedule summary={summary} ctx={ctx} branchName={branchName} />
            )}
          </CardContent>
        </Card>
        <SystemStatusCard />
      </div>
    </>
  );
}

function appointmentsHint(s: TodaySummary): string {
  if (s.closed) return 'Closed today';
  if (s.booked === 0) return 'Nothing booked yet';
  const parts = [`${s.completed} done`];
  if (s.inSalon) parts.push(`${s.inSalon} in the salon`);
  parts.push(`${s.toCome} to come`);
  if (s.dropped) parts.push(`${s.dropped} cancelled or no-show`);
  return parts.join(' · ');
}

function staffHint(s: TodaySummary, clockedIn: number | undefined): string {
  const rostered = `of ${s.rostered} rostered today`;
  return clockedIn === undefined ? rostered : `${rostered} · ${clockedIn} clocked in`;
}

function Schedule({
  summary,
  ctx,
  branchName,
}: {
  summary: TodaySummary;
  ctx: FormatContext;
  /** Set when several branches are in view, to label each row. */
  branchName: Map<string, string> | null;
}) {
  if (summary.closed && summary.schedule.length === 0) {
    return <EmptyState icon={CalendarOff} title="Closed today" />;
  }
  if (summary.schedule.length === 0) {
    return (
      <EmptyState
        icon={CalendarDays}
        title={summary.booked === 0 ? 'Nothing booked today' : 'All done for today'}
        description={
          summary.booked === 0
            ? 'Bookings for today will show here.'
            : `${summary.completed} appointment${summary.completed === 1 ? '' : 's'} completed.`
        }
      />
    );
  }
  const shown = summary.schedule.slice(0, SCHEDULE_ROWS);
  const more = summary.schedule.length - shown.length;
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-lg border">
        {shown.map((a) => (
          <ScheduleRow
            key={a.id}
            appointment={a}
            ctx={ctx}
            branch={branchName?.get(a.branchId) ?? null}
          />
        ))}
      </ul>
      {more > 0 && (
        <p className="text-sm text-muted-foreground">
          {more} more later today.{' '}
          <Link href="/appointments" className="font-medium text-primary hover:underline">
            See them in the calendar
          </Link>
        </p>
      )}
    </div>
  );
}

function ScheduleRow({
  appointment: a,
  ctx,
  branch,
}: {
  appointment: Appointment;
  ctx: FormatContext;
  branch: string | null;
}) {
  const time = (iso: string) => formatDateTime(iso, ctx, { timeStyle: 'short' });
  const client = a.customer?.fullName ?? a.guestName ?? 'Walk-in';
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="shrink-0 sm:w-40">
        <p className="text-sm font-medium whitespace-nowrap tabular-nums">
          {time(a.startsAt)} – {time(a.endsAt)}
        </p>
        {branch && <p className="text-xs text-muted-foreground">{branch}</p>}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-medium">
          <span className="truncate">{client}</span>
          {a.customer?.allergies && (
            <Badge variant="warning" title={a.customer.allergies}>
              <CircleAlert aria-hidden />
              Allergy
            </Badge>
          )}
        </p>
        <p className="truncate text-sm text-muted-foreground">
          {a.lines.map((l) => `${l.serviceName} with ${l.employeeName}`).join(', ')}
        </p>
      </div>
      <AppointmentStatusBadge status={a.status} className="self-start sm:self-center" />
    </li>
  );
}
