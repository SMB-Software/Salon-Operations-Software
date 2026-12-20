'use client';

import {
  isMoney,
  type Payroll,
  type PayrollItem,
  type PayrollRun,
  type PayrollStatus,
} from '@salon/shared';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Coins,
  Landmark,
  Loader2,
  Lock,
  MinusCircle,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Undo2,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { cn } from '@/lib/utils';
import { usePermission } from '@/stores/session-store';
import {
  type RunAction,
  useAddPayrollItem,
  useDeletePayrollRun,
  usePayrollRun,
  usePayrollRunAction,
  useRemovePayrollItem,
} from '../api/use-payroll';

const STEPS: { status: PayrollStatus; label: string }[] = [
  { status: 'DRAFT', label: 'Review' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'LOCKED', label: 'Locked' },
];

const CONFIRM: Record<
  Exclude<RunAction, 'recalculate'>,
  { title: string; description: string; label: string }
> = {
  approve: {
    title: 'Approve this payroll?',
    description:
      'The figures are checked against the latest sales, salaries and advances first. Once approved, nothing can be changed unless it is reopened.',
    label: 'Approve',
  },
  reopen: {
    title: 'Reopen this payroll?',
    description: 'It goes back to draft for changes and needs approving again.',
    label: 'Reopen',
  },
  lock: {
    title: 'Lock this payroll?',
    description:
      'Do this once everyone is paid. Commissions and tips are marked paid out and advance recoveries are booked. A locked payroll can never change.',
    label: 'Lock payroll',
  },
};

/**
 * One payroll run: the review step of the wizard. Drafts can be
 * recalculated and given manual lines; the owner approves; once paid, the
 * run is locked for good.
 */
export function PayrollRunDetail({ id }: { id: string }) {
  const ctx = useFormatContext();
  const router = useRouter();
  const run = usePayrollRun(id);
  const action = usePayrollRunAction();
  const remove = useDeletePayrollRun();
  const canManage = usePermission('payroll.manage');
  const canApprove = usePermission('payroll.approve');
  const [confirming, setConfirming] = useState<Exclude<RunAction, 'recalculate'> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  if (run.isError) return <QueryError error={run.error} onRetry={() => void run.refetch()} />;
  if (!run.data) return <Skeleton className="h-96 w-full" />;

  const data = run.data;
  const money = { ...ctx, currency: data.currencyCode };
  const fmt = (amount: string) => formatMoney(amount, money);
  const draft = data.status === 'DRAFT';

  const perform = (kind: RunAction) => {
    setFailure(null);
    action.mutate(
      { id, action: kind },
      {
        onSuccess: () => {
          setChanged(false);
          toast.success(
            {
              recalculate: 'Payroll recalculated',
              approve: 'Payroll approved',
              reopen: 'Payroll reopened',
              lock: 'Payroll locked',
            }[kind],
          );
        },
        onError: (error) => {
          if (error instanceof ApiError && error.reason === 'PAYROLL_CHANGED') setChanged(true);
          setFailure(errorMessage(error));
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link href="/payroll">
          <ArrowLeft aria-hidden />
          Payroll runs
        </Link>
      </Button>
      <PageHeader
        title={`${data.name} payroll`}
        description={`${data.startDate} – ${data.endDate} · calculated ${formatDateTime(data.calculatedAt, ctx)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {draft && canManage && (
              <>
                <Button variant="outline" onClick={() => setDeleting(true)}>
                  <Trash2 aria-hidden />
                  Delete
                </Button>
                <Button
                  variant="outline"
                  disabled={action.isPending}
                  onClick={() => perform('recalculate')}
                >
                  <RefreshCw className={cn(action.isPending && 'animate-spin')} aria-hidden />
                  Recalculate
                </Button>
              </>
            )}
            {draft && canApprove && (
              <Button disabled={action.isPending} onClick={() => setConfirming('approve')}>
                <Check aria-hidden />
                Approve
              </Button>
            )}
            {data.status === 'APPROVED' && canApprove && (
              <>
                <Button variant="outline" onClick={() => setConfirming('reopen')}>
                  <Undo2 aria-hidden />
                  Reopen
                </Button>
                <Button onClick={() => setConfirming('lock')}>
                  <Lock aria-hidden />
                  Lock
                </Button>
              </>
            )}
          </div>
        }
      />

      <Stepper status={data.status} />

      {failure && (
        <FormAlert>
          {failure}
          {changed && canManage && (
            <Button
              variant="link"
              className="ml-1 h-auto p-0"
              onClick={() => perform('recalculate')}
            >
              Recalculate now
            </Button>
          )}
        </FormAlert>
      )}
      {draft && !canApprove && (
        <FormAlert tone="info">
          When the review is done, ask the business owner to approve this payroll.
        </FormAlert>
      )}
      {data.status === 'APPROVED' && (
        <FormAlert tone="info">
          Approved by {data.approvedBy ?? 'the owner'}. Pay everyone, then lock the payroll.
        </FormAlert>
      )}
      {data.status === 'LOCKED' && (
        <FormAlert tone="success">
          Locked by {data.lockedBy ?? 'the owner'}
          {data.lockedAt && ` on ${formatDateTime(data.lockedAt, ctx)}`}. This payroll is final.
        </FormAlert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Gross pay" value={fmt(data.totalGross)} icon={Wallet} />
        <StatCard label="Deductions" value={fmt(data.totalDeductions)} icon={MinusCircle} />
        <StatCard
          label="Net pay"
          value={fmt(data.totalNet)}
          icon={Coins}
          hint={`${data.employeeCount} ${data.employeeCount === 1 ? 'person' : 'people'}`}
        />
        <StatCard
          label="Employer contributions"
          value={fmt(data.totalEmployer)}
          icon={Landmark}
          hint="E.g. EPF 12%, ETF 3%"
        />
      </div>

      {data.payrolls.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nobody to pay: set salaries under Pay set-up, then recalculate.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.payrolls.map((payroll) => (
            <PayrollCard
              key={payroll.id}
              run={data}
              payroll={payroll}
              fmt={fmt}
              editable={draft && canManage}
            />
          ))}
        </div>
      )}

      {confirming && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirming(null)}
          title={CONFIRM[confirming].title}
          description={CONFIRM[confirming].description}
          confirmLabel={CONFIRM[confirming].label}
          onConfirm={() => {
            perform(confirming);
            setConfirming(null);
          }}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete the ${data.name} draft?`}
        description="Nothing has been paid out from a draft. You can run the month again."
        confirmLabel="Delete draft"
        destructive
        onConfirm={() =>
          remove.mutate(id, {
            onSuccess: () => {
              toast.success('Draft deleted');
              router.push('/payroll');
            },
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      />
    </div>
  );
}

function Stepper({ status }: { status: PayrollStatus }) {
  const current = STEPS.findIndex((s) => s.status === status);
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label="Payroll progress">
      {STEPS.map((step, i) => {
        const done = i < current || status === 'LOCKED';
        const active = i === current;
        return (
          <li key={step.status} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-6 bg-border sm:w-10" aria-hidden />}
            <span
              aria-current={active ? 'step' : undefined}
              className={cn(
                'flex items-center gap-1.5 rounded-full border px-3 py-1',
                active && 'border-primary bg-primary/10 font-medium text-foreground',
                !active && done && 'text-foreground',
                !active && !done && 'text-muted-foreground',
              )}
            >
              {done ? (
                <CheckCircle2 className="size-4 text-success" aria-hidden />
              ) : (
                <span className="font-mono text-xs">{i + 1}</span>
              )}
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PayrollCard({
  run,
  payroll,
  fmt,
  editable,
}: {
  run: PayrollRun;
  payroll: Payroll;
  fmt: (amount: string) => string;
  editable: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const removeItem = useRemovePayrollItem();
  const groups: { title: string; items: PayrollItem[] }[] = [
    { title: 'Earnings', items: payroll.items.filter((i) => i.type === 'EARNING') },
    { title: 'Deductions', items: payroll.items.filter((i) => i.type === 'DEDUCTION') },
    {
      title: 'Paid by the business',
      items: payroll.items.filter((i) => i.type === 'EMPLOYER_CONTRIBUTION'),
    },
  ];
  const negative = payroll.netPay.startsWith('-');

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="text-lg">{payroll.employeeName}</CardTitle>
          {payroll.jobTitle && <p className="text-sm text-muted-foreground">{payroll.jobTitle}</p>}
        </div>
        <div className="text-right">
          <p className={cn('text-lg font-semibold tabular-nums', negative && 'text-destructive')}>
            {fmt(payroll.netPay)}
          </p>
          <p className="text-xs text-muted-foreground">Net pay</p>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {groups.map(
          (group) =>
            group.items.length > 0 && (
              <div key={group.title} className="space-y-1">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {group.title}
                </p>
                <ul className="divide-y rounded-md border">
                  {group.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5"
                    >
                      <span className="min-w-0">
                        {item.name}
                        {item.rate && item.baseAmount && (
                          <span className="block text-xs text-muted-foreground">
                            {Number(item.rate)}% of {fmt(item.baseAmount)}
                          </span>
                        )}
                        {item.isManual && (
                          <span className="block text-xs text-muted-foreground">Added by hand</span>
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="tabular-nums">{fmt(item.amount)}</span>
                        {editable && item.isManual && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove ${item.name}`}
                            disabled={removeItem.isPending}
                            onClick={() =>
                              removeItem.mutate(
                                { runId: run.id, payrollId: payroll.id, itemId: item.id },
                                { onError: (error) => toast.error(errorMessage(error)) },
                              )
                            }
                          >
                            <X />
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ),
        )}
        <dl className="grid grid-cols-2 gap-1 border-t pt-3">
          <dt className="text-muted-foreground">Gross</dt>
          <dd className="text-right tabular-nums">{fmt(payroll.grossPay)}</dd>
          <dt className="text-muted-foreground">Deductions</dt>
          <dd className="text-right tabular-nums">{fmt(payroll.totalDeductions)}</dd>
        </dl>
        {negative && (
          <FormAlert>Net pay is below zero: add an earning or remove a deduction.</FormAlert>
        )}
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Add line
            </Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <Link href={`/payroll/payslips/${payroll.id}`} target="_blank">
              <Printer aria-hidden />
              Payslip
            </Link>
          </Button>
        </div>
      </CardContent>
      {adding && <AddLineDialog run={run} payroll={payroll} onClose={() => setAdding(false)} />}
    </Card>
  );
}

function AddLineDialog({
  run,
  payroll,
  onClose,
}: {
  run: PayrollRun;
  payroll: Payroll;
  onClose: () => void;
}) {
  const add = useAddPayrollItem();
  const [type, setType] = useState<'EARNING' | 'DEDUCTION'>('EARNING');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [statutory, setStatutory] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const valid = name.trim().length > 0 && isMoney(amount) && Number(amount) > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !add.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a line for {payroll.employeeName}</DialogTitle>
          <DialogDescription>
            A one-off bonus, overtime or deduction for {run.name} only.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            add.mutate(
              {
                runId: run.id,
                payrollId: payroll.id,
                type,
                name: name.trim(),
                amount,
                statutory: type === 'EARNING' && statutory,
              },
              {
                onSuccess: () => {
                  toast.success('Line added');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="line-type" label="Kind">
              <NativeSelect
                value={type}
                onChange={(e) => setType(e.target.value as 'EARNING' | 'DEDUCTION')}
              >
                <option value="EARNING">Earning</option>
                <option value="DEDUCTION">Deduction</option>
              </NativeSelect>
            </FormField>
            <FormField id="line-amount" label="Amount">
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.trim())}
              />
            </FormField>
          </div>
          <FormField id="line-name" label="Description" hint="Printed on the payslip.">
            <Input
              autoFocus
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          {type === 'EARNING' && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="line-statutory"
                checked={statutory}
                onCheckedChange={(v) => setStatutory(v === true)}
              />
              <Label htmlFor="line-statutory" className="font-normal">
                Counts for EPF/ETF (statutory earnings)
              </Label>
            </div>
          )}
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || add.isPending}>
              {add.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Add line
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
