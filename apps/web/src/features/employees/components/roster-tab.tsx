'use client';

import { addDays, localDate, startOfWeek } from '@salon/shared';
import { CalendarRange, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/format';
import { useFormatContext, useWorkingBranch } from '@/lib/session';
import { useRoster } from '../api/use-employees';

/** Who works when this week, at the branch chosen in the header. */
export function RosterTab() {
  const branch = useWorkingBranch();
  const ctx = useFormatContext();
  const timeZone = branch?.timezone ?? ctx.timeZone;
  const [weekStart, setWeekStart] = useState(() => startOfWeek(localDate(new Date(), timeZone)));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const roster = useRoster({ branchId: branch?.id ?? null, from: days[0]!, to: days[6]! });
  const time = (iso: string) =>
    formatDateTime(iso, { ...ctx, timeZone }, { hour: '2-digit', minute: '2-digit' });
  const dayLabel = (date: string) =>
    new Intl.DateTimeFormat(ctx.locale, {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Previous week"
          onClick={() => setWeekStart(addDays(weekStart, -7))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Next week"
          onClick={() => setWeekStart(addDays(weekStart, 7))}
        >
          <ChevronRight />
        </Button>
        <span className="text-sm font-medium">
          Week of {dayLabel(days[0]!)} · {branch?.name}
        </span>
      </div>
      {roster.isError ? (
        <QueryError error={roster.error} onRetry={() => void roster.refetch()} />
      ) : !roster.data ? (
        <Skeleton className="h-48 w-full" />
      ) : roster.data.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title="Nobody is rostered here"
          description="Set working hours from the staff list."
        />
      ) : (
        <Card className="overflow-x-auto py-0">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="px-3 py-2 font-medium">Staff</th>
                {days.map((d) => (
                  <th key={d} className="px-2 py-2 font-medium">
                    {dayLabel(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {roster.data.map((entry) => (
                <tr key={entry.employee.id}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {entry.employee.fullName}
                  </th>
                  {entry.days.map((day) => (
                    <td key={day.date} className="px-2 py-2 align-top">
                      {day.onLeave && day.working.length === 0 ? (
                        <Badge variant="warning">Leave</Badge>
                      ) : day.working.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <div className="space-y-0.5 tabular-nums">
                          {day.working.map((w) => (
                            <div key={w.startsAt}>
                              {time(w.startsAt)}–{time(w.endsAt)}
                            </div>
                          ))}
                          {day.onLeave && <Badge variant="warning">Part leave</Badge>}
                        </div>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
