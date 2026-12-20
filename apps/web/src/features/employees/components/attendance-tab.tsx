'use client';

import { localDate } from '@salon/shared';
import { Clock } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext, useWorkingBranch } from '@/lib/session';
import { useAttendance, useClockIn, useClockOut, useEmployees } from '../api/use-employees';

/** Today's clock-ins at the branch chosen in the header. */
export function AttendanceTab() {
  const branch = useWorkingBranch();
  const ctx = useFormatContext();
  const timeZone = branch?.timezone ?? ctx.timeZone;
  const today = localDate(new Date(), timeZone);
  const attendance = useAttendance({ branchId: branch?.id ?? null, date: today });
  const staff = useEmployees({ branchId: branch?.id, status: 'ACTIVE' });
  const clockIn = useClockIn();
  const clockOut = useClockOut();
  const time = (iso: string) =>
    formatDateTime(iso, { ...ctx, timeZone }, { hour: '2-digit', minute: '2-digit' });
  const onError = (error: Error) => toast.error(errorMessage(error));

  if (attendance.isError) {
    return <QueryError error={attendance.error} onRetry={() => void attendance.refetch()} />;
  }
  if (!attendance.data || !staff.data) return <Skeleton className="h-48 w-full" />;
  if (staff.data.items.length === 0) {
    return <EmptyState icon={Clock} title="No staff at this branch" />;
  }

  return (
    <Card className="divide-y py-0">
      {staff.data.items.map((employee) => {
        const records = attendance.data.filter((r) => r.employeeId === employee.id);
        const open = records.find((r) => !r.clockOutAt);
        return (
          <div key={employee.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{employee.fullName}</p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {records.length === 0
                  ? 'Not in yet'
                  : records
                      .map(
                        (r) => `${time(r.clockInAt)}–${r.clockOutAt ? time(r.clockOutAt) : 'now'}`,
                      )
                      .join(', ')}
              </p>
            </div>
            {open ? (
              <Button
                variant="outline"
                disabled={clockOut.isPending}
                onClick={() =>
                  clockOut.mutate(
                    { employeeId: employee.id },
                    { onSuccess: () => toast.success(`${employee.fullName} clocked out`), onError },
                  )
                }
              >
                Clock out
              </Button>
            ) : (
              <Button
                disabled={clockIn.isPending || !branch}
                onClick={() =>
                  branch &&
                  clockIn.mutate(
                    { employeeId: employee.id, branchId: branch.id },
                    { onSuccess: () => toast.success(`${employee.fullName} clocked in`), onError },
                  )
                }
              >
                Clock in
              </Button>
            )}
          </div>
        );
      })}
    </Card>
  );
}
