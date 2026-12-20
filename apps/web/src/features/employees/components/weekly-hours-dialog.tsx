'use client';

import type { Employee, ShiftRule } from '@salon/shared';
import { Loader2, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/form-errors';
import { useSessionStore } from '@/stores/session-store';
import { useSetWeeklySchedule, useShiftRules } from '../api/use-employees';
import { TIME_OPTIONS, WEEKDAYS } from '../lib/time-options';

interface Range {
  branchId: string;
  startMinute: number;
  endMinute: number;
}

/** The repeating week: one or more ranges per day (split shifts), at any branch. */
export function WeeklyHoursDialog({
  employee,
  onClose,
}: {
  employee: Employee;
  onClose: () => void;
}) {
  const rules = useShiftRules(employee.id);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Working hours: {employee.fullName}</DialogTitle>
          <DialogDescription>
            Repeats every week. Days without hours are days off. Record holidays and sick days as
            leave instead.
          </DialogDescription>
        </DialogHeader>
        {rules.isError ? (
          <QueryError error={rules.error} onRetry={() => void rules.refetch()} />
        ) : !rules.data ? (
          <Skeleton className="h-72 w-full" />
        ) : (
          <WeekEditor employee={employee} rules={rules.data} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function WeekEditor({
  employee,
  rules,
  onClose,
}: {
  employee: Employee;
  rules: ShiftRule[];
  onClose: () => void;
}) {
  const branches = useSessionStore((s) => s.me?.branches ?? []);
  const save = useSetWeeklySchedule();
  const [failure, setFailure] = useState<string | null>(null);
  const [week, setWeek] = useState<Record<number, Range[]>>(() => {
    const initial: Record<number, Range[]> = {};
    for (const day of WEEKDAYS) {
      initial[day.value] = rules
        .filter((r) => r.weekday === day.value)
        .sort((a, b) => a.startMinute - b.startMinute)
        .map(({ branchId, startMinute, endMinute }) => ({ branchId, startMinute, endMinute }));
    }
    return initial;
  });

  const setDay = (weekday: number, ranges: Range[]) =>
    setWeek((w) => ({ ...w, [weekday]: ranges }));
  const lastRange = Object.values(week).flat().at(-1);
  const newRange = (): Range =>
    lastRange
      ? { ...lastRange }
      : { branchId: employee.branchId, startMinute: 540, endMinute: 1080 };

  const invalid = Object.values(week).some((ranges) =>
    ranges.some((r) => r.endMinute <= r.startMinute),
  );

  const submit = () => {
    const shifts = WEEKDAYS.flatMap((d) => week[d.value]!.map((r) => ({ weekday: d.value, ...r })));
    save.mutate(
      { employeeId: employee.id, shifts },
      {
        onSuccess: () => {
          toast.success('Working hours saved');
          onClose();
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );
  };

  return (
    <>
      <div className="divide-y">
        {WEEKDAYS.map((day) => {
          const ranges = week[day.value]!;
          return (
            <div key={day.value} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
              <span className="w-28 pt-2 text-sm font-medium">{day.long}</span>
              <div className="flex-1 space-y-2">
                {ranges.length === 0 && (
                  <p className="pt-2 text-sm text-muted-foreground">Day off</p>
                )}
                {ranges.map((range, i) => {
                  const update = (patch: Partial<Range>) =>
                    setDay(
                      day.value,
                      ranges.map((r, j) => (j === i ? { ...r, ...patch } : r)),
                    );
                  return (
                    <div key={i} className="flex flex-wrap items-center gap-2">
                      <NativeSelect
                        aria-label={`${day.long} start`}
                        className="w-28"
                        value={range.startMinute}
                        onChange={(e) => update({ startMinute: Number(e.target.value) })}
                      >
                        {TIME_OPTIONS.slice(0, -1).map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </NativeSelect>
                      <span className="text-muted-foreground">to</span>
                      <NativeSelect
                        aria-label={`${day.long} end`}
                        className="w-28"
                        aria-invalid={range.endMinute <= range.startMinute ? true : undefined}
                        value={range.endMinute}
                        onChange={(e) => update({ endMinute: Number(e.target.value) })}
                      >
                        {TIME_OPTIONS.slice(1).map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </NativeSelect>
                      {branches.length > 1 && (
                        <NativeSelect
                          aria-label={`${day.long} branch`}
                          className="w-40"
                          value={range.branchId}
                          onChange={(e) => update({ branchId: e.target.value })}
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </NativeSelect>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${day.long} hours`}
                        onClick={() =>
                          setDay(
                            day.value,
                            ranges.filter((_, j) => j !== i),
                          )
                        }
                      >
                        <X />
                      </Button>
                    </div>
                  );
                })}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDay(day.value, [...ranges, newRange()])}
              >
                <Plus aria-hidden />
                {ranges.length ? 'Split shift' : 'Add hours'}
              </Button>
            </div>
          );
        })}
      </div>
      {invalid && <FormAlert>Each shift must end after it starts.</FormAlert>}
      {failure && <FormAlert>{failure}</FormAlert>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={save.isPending || invalid}>
          {save.isPending && <Loader2 className="animate-spin" aria-hidden />}
          Save hours
        </Button>
      </DialogFooter>
    </>
  );
}
