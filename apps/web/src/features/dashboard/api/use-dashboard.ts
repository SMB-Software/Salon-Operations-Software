'use client';

import type { AttendanceRecord, CalendarResponse, Customer } from '@salon/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { calendarQuery } from '@/features/appointments/api/use-appointments';
import { attendanceQuery } from '@/features/employees/api/use-employees';
import { api } from '@/lib/api-client';

/** A branch in view and its own local date (branches may sit in different time zones). */
export interface BranchToday {
  id: string;
  today: string;
}

/**
 * Today's calendar feed and attendance for each branch in view. Shares cache
 * entries with the calendar and staff screens, so moving between them is instant.
 */
export function useBranchesToday(
  branches: readonly BranchToday[],
  { calendars, attendance }: { calendars: boolean; attendance: boolean },
) {
  const calendarResults = useQueries({
    queries: branches.map((b) => ({
      ...calendarQuery({ branchId: b.id, from: b.today, to: b.today }),
      enabled: calendars,
    })),
  });
  const attendanceResults = useQueries({
    queries: branches.map((b) => ({
      ...attendanceQuery({ branchId: b.id, date: b.today }),
      enabled: attendance,
    })),
  });

  const calendarData = calendarResults.map((r) => r.data);
  const attendanceData = attendanceResults.map((r) => r.data);
  const failed = calendarResults.find((r) => r.isError);
  return {
    /** Feeds in branch order, or null until every branch has loaded. */
    calendars: calendarData.every(Boolean) ? (calendarData as CalendarResponse[]) : null,
    calendarError: failed?.error ?? null,
    retry: () => {
      for (const r of calendarResults) if (r.isError) void r.refetch();
    },
    /** People clocked in now across the branches, or undefined until known. */
    clockedIn: attendanceData.every(Boolean)
      ? (attendanceData as AttendanceRecord[][]).flat().filter((r) => r.clockOutAt === null).length
      : undefined,
  };
}

/**
 * Clients added since `createdFrom` (an instant): only the count is read.
 * Keyed under `customers` so adding or merging a client refreshes it.
 */
export function useNewClientCount(createdFrom: string, enabled: boolean) {
  return useQuery({
    queryKey: ['customers', 'new-count', createdFrom],
    queryFn: async () =>
      (await api.list<Customer>('/customers', { query: { createdFrom, pageSize: 1 } })).meta
        .totalItems,
    enabled,
    refetchInterval: 5 * 60_000,
  });
}

/** The current time, ticking every minute, so "to come" and "on shift" move on. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
