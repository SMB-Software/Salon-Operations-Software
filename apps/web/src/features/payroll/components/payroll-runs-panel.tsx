'use client';

import { localDate, type PayrollRunSummary } from '@salon/shared';
import { ChevronLeft, ChevronRight, Loader2, Plus, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { monthLabel, shiftMonth } from '@/components/shared/month-picker';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import { useCreatePayrollRun, usePayrollRuns } from '../api/use-payroll';
import { MyPayslips } from './my-payslips';
import { PayrollStatusBadge } from './payroll-badges';
import { PayrollNav } from './payroll-nav';

/** Managers see the runs; staff see their own payslips. */
export function PayrollHome() {
  const canView = usePermission('payroll.view');
  return canView ? <PayrollRunsPanel /> : <MyPayslips />;
}

/**
 * Monthly payroll runs, newest first. A run is calculated as a draft,
 * reviewed, approved by the owner and locked (paid); then it never changes.
 */
export function PayrollRunsPanel() {
  const ctx = useFormatContext();
  const canManage = usePermission('payroll.manage');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const runs = usePayrollRuns({ page });
  const meta = runs.data?.meta;
  const latest = page === 1 ? runs.data?.items[0] : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payroll"
        description="One run per month: calculate, review, approve, then lock it once paid."
        actions={
          canManage && (
            <Button onClick={() => setCreating(true)} disabled={!runs.data}>
              <Plus aria-hidden />
              New payroll
            </Button>
          )
        }
      />
      <PayrollNav />

      {runs.isError ? (
        <QueryError error={runs.error} onRetry={() => void runs.refetch()} />
      ) : !runs.data ? (
        <Skeleton className="h-64 w-full" />
      ) : runs.data.items.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No payroll runs yet"
          description="Set up salaries and statutory contributions under Pay set-up, then run the month."
          action={
            canManage && (
              <Button onClick={() => setCreating(true)}>
                <Plus aria-hidden />
                New payroll
              </Button>
            )
          }
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Staff</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Gross</TableHead>
                  <TableHead className="text-right">Net pay</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.data.items.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell>
                      <Link
                        href={`/payroll/runs/${run.id}`}
                        className="font-medium hover:underline"
                      >
                        {run.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {run.startDate} – {run.endDate}
                      </span>
                    </TableCell>
                    <TableCell>
                      <PayrollStatusBadge status={run.status} />
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {run.employeeCount}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {formatMoney(run.totalGross, { ...ctx, currency: run.currencyCode })}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatMoney(run.totalNet, { ...ctx, currency: run.currencyCode })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <span>
                Page {meta.page} of {meta.totalPages}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next page"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </>
      )}

      {creating && <NewRunDialog latest={latest} onClose={() => setCreating(false)} />}
    </div>
  );
}

/** Step 1 of the run wizard: pick the month; the API calculates the draft. */
function NewRunDialog({
  latest,
  onClose,
}: {
  latest: PayrollRunSummary | undefined;
  onClose: () => void;
}) {
  const ctx = useFormatContext();
  const router = useRouter();
  const create = useCreatePayrollRun();
  const open = latest && latest.status !== 'LOCKED' ? latest : undefined;
  const [month, setMonth] = useState(() =>
    latest
      ? shiftMonth(latest.startDate.slice(0, 7), 1)
      : localDate(new Date(), ctx.timeZone).slice(0, 7),
  );
  const [failure, setFailure] = useState<string | null>(null);

  return (
    <Dialog open onOpenChange={(o) => !o && !create.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New payroll</DialogTitle>
          <DialogDescription>
            Calculates a draft for everyone with a salary, unpaid commission or tips. You can review
            and adjust it before approval.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <FormAlert tone="info">
            Finish the {open.name} payroll first: lock it once paid, or delete the draft.
          </FormAlert>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(
                { month },
                {
                  onSuccess: (run) => {
                    toast.success(`${run.name} payroll calculated`);
                    router.push(`/payroll/runs/${run.id}`);
                  },
                  onError: (error) => setFailure(errorMessage(error)),
                },
              );
            }}
          >
            <FormField
              id="run-month"
              label="Month"
              hint={latest ? `Last run: ${latest.name}` : 'Runs follow each other month by month.'}
            >
              <Input
                type="month"
                value={month}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
              />
            </FormField>
            <ol className="space-y-1 text-sm text-muted-foreground">
              <li>1. Calculate {monthLabel(month, ctx.locale)} (draft)</li>
              <li>2. Review each payslip; add bonuses or deductions</li>
              <li>3. Owner approves</li>
              <li>4. Lock once paid: commissions and advances are settled</li>
            </ol>
            {failure && <FormAlert>{failure}</FormAlert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <Loader2 className="animate-spin" aria-hidden />}
                Calculate payroll
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
