'use client';

import {
  addDays,
  type Employee,
  LEAVE_TYPES,
  type LeaveType,
  localDate,
  zonedTimeToUtc,
} from '@salon/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { useAddLeave, useCancelLeave, useLeaves } from '../api/use-employees';

export const LEAVE_LABEL: Record<LeaveType, string> = {
  ANNUAL: 'Annual leave',
  SICK: 'Sick leave',
  CASUAL: 'Casual leave',
  UNPAID: 'Unpaid leave',
  OTHER: 'Other',
};

/** Whole-day leave in the business time zone; the calendar stops offering those days. */
export function LeaveDialog({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const ctx = useFormatContext();
  const today = localDate(new Date(), ctx.timeZone);
  const leaves = useLeaves(employee.id);
  const add = useAddLeave();
  const cancel = useCancelLeave();
  const [type, setType] = useState<LeaveType>('ANNUAL');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const invalid = !from || !to || to < from;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    add.mutate(
      {
        employeeId: employee.id,
        type,
        startsAt: zonedTimeToUtc(from, 0, ctx.timeZone).toISOString(),
        endsAt: zonedTimeToUtc(addDays(to, 1), 0, ctx.timeZone).toISOString(),
        reason: reason.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success('Leave recorded');
          setReason('');
          setFailure(null);
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Leave: {employee.fullName}</DialogTitle>
          <DialogDescription>
            Existing appointments on those days stay booked: move them from the calendar.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <FormField id="leave-type" label="Type">
            <NativeSelect value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
              {LEAVE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {LEAVE_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="leave-reason" label="Reason (optional)">
            <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <FormField id="leave-from" label="From">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </FormField>
          <FormField
            id="leave-to"
            label="To (inclusive)"
            error={invalid ? 'Ends before it starts' : undefined}
          >
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </FormField>
          {failure && <FormAlert className="sm:col-span-2">{failure}</FormAlert>}
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" disabled={add.isPending || invalid}>
              {add.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Record leave
            </Button>
          </div>
        </form>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Recorded leave</h3>
          {leaves.isError ? (
            <QueryError error={leaves.error} onRetry={() => void leaves.refetch()} />
          ) : !leaves.data ? (
            <Skeleton className="h-16 w-full" />
          ) : leaves.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">None upcoming.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {leaves.data.map((leave) => (
                <li key={leave.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{LEAVE_LABEL[leave.type]}</p>
                    <p className="text-muted-foreground">
                      {formatDateTime(leave.startsAt, ctx, { dateStyle: 'medium' })} –{' '}
                      {formatDateTime(new Date(new Date(leave.endsAt).getTime() - 1), ctx, {
                        dateStyle: 'medium',
                      })}
                    </p>
                  </div>
                  {leave.cancelledAt ? (
                    <Badge variant="muted">Cancelled</Badge>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={cancel.isPending}
                      onClick={() =>
                        cancel.mutate(
                          { employeeId: employee.id, leaveId: leave.id },
                          { onError: (error) => toast.error(errorMessage(error)) },
                        )
                      }
                    >
                      Cancel leave
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
