'use client';

import type { Branch, BranchSchedule, BusinessHours } from '@salon/shared';
import { Loader2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { TIME_OPTIONS, WEEKDAYS } from '@/features/employees/lib/time-options';
import { errorMessage } from '@/lib/form-errors';
import {
  useAddClosure,
  useBranchSchedule,
  useRemoveClosure,
  useSetBusinessHours,
} from '../api/use-settings';

/** Settings → Branches → Opening hours: when the branch takes bookings, and closed dates. */
export function BranchHoursDialog({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const schedule = useBranchSchedule(branch.id);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Opening hours: {branch.name}</DialogTitle>
          <DialogDescription>
            Bookings outside these hours or on closed dates are refused unless someone overrides.
          </DialogDescription>
        </DialogHeader>
        {schedule.isError ? (
          <QueryError error={schedule.error} onRetry={() => void schedule.refetch()} />
        ) : !schedule.data ? (
          <Skeleton className="h-80 w-full" />
        ) : (
          <HoursEditor schedule={schedule.data} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Day = { open: boolean; openMinute: number; closeMinute: number };

function HoursEditor({ schedule, onClose }: { schedule: BranchSchedule; onClose: () => void }) {
  const save = useSetBusinessHours();
  const addClosure = useAddClosure();
  const removeClosure = useRemoveClosure();
  const [failure, setFailure] = useState<string | null>(null);
  const [closure, setClosure] = useState({ date: '', reason: '' });
  const notSet = schedule.hours.length === 0;
  const [days, setDays] = useState<Record<number, Day>>(() =>
    Object.fromEntries(
      WEEKDAYS.map((d) => {
        const h = schedule.hours.find((x) => x.weekday === d.value);
        return [
          d.value,
          {
            open: notSet ? d.value !== 7 : Boolean(h),
            openMinute: h?.openMinute ?? 540,
            closeMinute: h?.closeMinute ?? 1080,
          },
        ];
      }),
    ),
  );
  const invalid = Object.values(days).some((d) => d.open && d.closeMinute <= d.openMinute);
  const onError = (error: Error) => toast.error(errorMessage(error));

  const submit = () => {
    const hours: BusinessHours[] = WEEKDAYS.filter((d) => days[d.value]!.open).map((d) => ({
      weekday: d.value,
      openMinute: days[d.value]!.openMinute,
      closeMinute: days[d.value]!.closeMinute,
    }));
    save.mutate(
      { branchId: schedule.branchId, hours },
      {
        onSuccess: () => {
          toast.success('Opening hours saved');
          onClose();
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );
  };

  return (
    <>
      {notSet && (
        <FormAlert tone="info">
          No opening hours yet: bookings are not limited by time. Save to start enforcing them.
        </FormAlert>
      )}
      <div className="divide-y">
        {WEEKDAYS.map((d) => {
          const day = days[d.value]!;
          const update = (patch: Partial<Day>) =>
            setDays((all) => ({ ...all, [d.value]: { ...day, ...patch } }));
          return (
            <div key={d.value} className="flex flex-wrap items-center gap-3 py-2">
              <div className="flex w-32 items-center gap-2">
                <Checkbox
                  id={`open-${d.value}`}
                  checked={day.open}
                  onCheckedChange={(v) => update({ open: v === true })}
                />
                <Label htmlFor={`open-${d.value}`}>{d.long}</Label>
              </div>
              {day.open ? (
                <>
                  <NativeSelect
                    aria-label={`${d.long} opens`}
                    className="w-28"
                    value={day.openMinute}
                    onChange={(e) => update({ openMinute: Number(e.target.value) })}
                  >
                    {TIME_OPTIONS.slice(0, -1).map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </NativeSelect>
                  <span className="text-muted-foreground">to</span>
                  <NativeSelect
                    aria-label={`${d.long} closes`}
                    className="w-28"
                    aria-invalid={day.closeMinute <= day.openMinute ? true : undefined}
                    value={day.closeMinute}
                    onChange={(e) => update({ closeMinute: Number(e.target.value) })}
                  >
                    {TIME_OPTIONS.slice(1).map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </NativeSelect>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">Closed</span>
              )}
            </div>
          );
        })}
      </div>
      {invalid && <FormAlert>Closing time must be after opening time.</FormAlert>}
      {failure && <FormAlert>{failure}</FormAlert>}
      <div className="flex justify-end">
        <Button onClick={submit} disabled={save.isPending || invalid}>
          {save.isPending && <Loader2 className="animate-spin" aria-hidden />}
          Save opening hours
        </Button>
      </div>

      <div className="space-y-3 border-t pt-4">
        <h3 className="text-sm font-medium">Closed dates</h3>
        <form
          className="grid gap-2 sm:grid-cols-[10rem_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!closure.date) return;
            addClosure.mutate(
              {
                branchId: schedule.branchId,
                date: closure.date,
                reason: closure.reason.trim() || null,
              },
              { onSuccess: () => setClosure({ date: '', reason: '' }), onError },
            );
          }}
        >
          <Input
            aria-label="Closed date"
            type="date"
            value={closure.date}
            onChange={(e) => setClosure((c) => ({ ...c, date: e.target.value }))}
          />
          <Input
            aria-label="Reason"
            placeholder="e.g. Poya day"
            maxLength={200}
            value={closure.reason}
            onChange={(e) => setClosure((c) => ({ ...c, reason: e.target.value }))}
          />
          <Button type="submit" variant="outline" disabled={!closure.date || addClosure.isPending}>
            Add
          </Button>
        </form>
        {schedule.closures.length === 0 ? (
          <p className="text-sm text-muted-foreground">No upcoming closures.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {schedule.closures.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="font-medium tabular-nums">{c.date}</span>
                <span className="flex-1 text-muted-foreground">{c.reason}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove closure on ${c.date}`}
                  onClick={() =>
                    removeClosure.mutate(
                      { branchId: schedule.branchId, closureId: c.id },
                      { onError },
                    )
                  }
                >
                  <Trash2 />
                </Button>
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
    </>
  );
}
