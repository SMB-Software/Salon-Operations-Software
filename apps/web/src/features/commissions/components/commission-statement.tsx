'use client';

import { type CommissionEntry, localDate, monthRange } from '@salon/shared';
import { Coins, HandCoins, Loader2, Percent, Plus, ReceiptText, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { MonthPicker } from '@/components/shared/month-picker';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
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
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { cn } from '@/lib/utils';
import { usePermission } from '@/stores/session-store';
import { useCommissionAdjustment, useCommissionStatement } from '../api/use-commissions';
import { KIND_LABEL } from '../lib/labels';
import { CommissionsNav } from './commissions-nav';

const SIGNED_MONEY = /^-?\d{1,12}(\.\d{1,2})?$/;

/**
 * A person's commission statement for a month: every entry (earned,
 * taken back, tips, adjustments) with the rule it was computed with.
 * Without `employeeId`: the signed-in person's own ("My commissions").
 */
export function CommissionStatementView({
  employeeId,
  initialMonth,
}: {
  employeeId?: string;
  initialMonth?: string;
}) {
  const ctx = useFormatContext();
  const thisMonth = localDate(new Date(), ctx.timeZone).slice(0, 7);
  const [month, setMonth] = useState(initialMonth ?? thisMonth);
  const [adjusting, setAdjusting] = useState(false);
  const canAdjust = usePermission('commissions.manage') && Boolean(employeeId);
  const { start, end } = monthRange(month);
  const statement = useCommissionStatement({ from: start, to: end, employeeId });
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const data = statement.data;
  const noProfile =
    statement.error instanceof ApiError && statement.error.reason === 'NO_STAFF_PROFILE';

  return (
    <div className="space-y-6">
      <PageHeader
        title={employeeId ? (data?.employee.fullName ?? 'Commission statement') : 'My commissions'}
        description={
          employeeId
            ? 'Commission statement: what was earned, taken back and adjusted.'
            : 'What you earned from your services and tips. Paid out with payroll.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MonthPicker value={month} onChange={setMonth} max={thisMonth} />
            {canAdjust && (
              <Button onClick={() => setAdjusting(true)}>
                <Plus aria-hidden />
                Adjustment
              </Button>
            )}
          </div>
        }
      />
      <CommissionsNav />

      {noProfile ? (
        <EmptyState
          icon={Percent}
          title="Your login is not linked to a staff profile"
          description="Ask an owner or manager to link your login on your staff profile."
        />
      ) : statement.isError ? (
        <QueryError error={statement.error} onRetry={() => void statement.refetch()} />
      ) : !data ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Sales" value={fmt(data.totals.sales)} icon={Wallet} />
            <StatCard label="Commission" value={fmt(data.totals.commission)} icon={Percent} />
            <StatCard label="Tips" value={fmt(data.totals.tips)} icon={HandCoins} />
            <StatCard
              label="Not paid out yet"
              value={fmt(data.unsettled)}
              icon={Coins}
              hint={`Up to ${end}, all months`}
            />
          </div>

          {data.entries.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="Nothing this month"
              description="Commissions appear here when invoices with these services are paid."
            />
          ) : (
            <Card className="py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>What</TableHead>
                    <TableHead className="hidden md:table-cell">Rule</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Sale</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.entries.map((entry) => (
                    <EntryRow key={entry.id} entry={entry} fmt={fmt} />
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </>
      )}

      {adjusting && employeeId && data && (
        <AdjustmentDialog
          employeeId={employeeId}
          name={data.employee.fullName}
          onClose={() => setAdjusting(false)}
        />
      )}
    </div>
  );
}

function EntryRow({ entry, fmt }: { entry: CommissionEntry; fmt: (amount: string) => string }) {
  const negative = entry.amount.startsWith('-');
  const rule = entry.rule;
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap text-muted-foreground">{entry.earnedOn}</TableCell>
      <TableCell>
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{entry.description}</span>
          {entry.kind !== 'COMMISSION' && (
            <Badge variant="secondary">{KIND_LABEL[entry.kind]}</Badge>
          )}
          {entry.reversesId && <Badge variant="warning">Taken back</Badge>}
          {entry.settledPayrollId && <Badge variant="muted">Paid out</Badge>}
        </span>
        {entry.invoice && (
          <Link
            href={`/sales/invoices/${entry.invoice.id}`}
            className="block text-xs text-muted-foreground hover:underline"
          >
            {entry.invoice.number}
          </Link>
        )}
        {entry.kind === 'ADJUSTMENT' && entry.createdBy.name && (
          <span className="block text-xs text-muted-foreground">By {entry.createdBy.name}</span>
        )}
      </TableCell>
      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
        {rule?.name ? (
          <>
            {rule.name}
            <span className="block text-xs">
              {rule.calcType === 'FIXED'
                ? `${fmt(rule.fixedAmount ?? '0')} each`
                : `${Number(rule.rate ?? 0)}%${rule.tiered ? ' (tiered)' : ''}`}
            </span>
          </>
        ) : (
          '—'
        )}
      </TableCell>
      <TableCell className="hidden text-right tabular-nums sm:table-cell">
        {entry.kind === 'COMMISSION' ? fmt(entry.baseAmount) : '—'}
      </TableCell>
      <TableCell
        className={cn('text-right font-medium tabular-nums', negative && 'text-destructive')}
      >
        {fmt(entry.amount)}
      </TableCell>
    </TableRow>
  );
}

function AdjustmentDialog({
  employeeId,
  name,
  onClose,
}: {
  employeeId: string;
  name: string;
  onClose: () => void;
}) {
  const adjust = useCommissionAdjustment();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = SIGNED_MONEY.test(amount) && Number(amount) !== 0 && reason.trim().length >= 3;

  return (
    <Dialog open onOpenChange={(open) => !open && !adjust.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust {name}&apos;s commission</DialogTitle>
          <DialogDescription>
            A positive amount pays more; a negative amount takes back. Paid with the next payroll.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            adjust.mutate(
              { employeeId, amount, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success('Adjustment recorded');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="adjust-amount" label="Amount" hint="E.g. 500 or -250">
            <Input
              autoFocus
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value.trim())}
            />
          </FormField>
          <FormField id="adjust-reason" label="Reason" hint="Shown on the statement and audited.">
            <Textarea maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || adjust.isPending}>
              {adjust.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Record adjustment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
