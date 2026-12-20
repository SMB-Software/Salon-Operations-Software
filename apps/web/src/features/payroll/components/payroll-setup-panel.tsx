'use client';

import {
  type ContributionKind,
  type EmployeeAdvance,
  isMoney,
  isRate,
  localDate,
  type PayrollEmployee,
  type SalaryItemType,
} from '@salon/shared';
import { HandCoins, Loader2, Plus, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  type ContributionRuleInput,
  useAdvances,
  useCancelAdvance,
  useContributionRules,
  useCreateAdvance,
  useCreateContributionRule,
  useCreateSalaryStructure,
  usePayrollEmployees,
  useUpdateContributionRule,
} from '../api/use-payroll';
import { AdvanceStatusBadge } from './payroll-badges';
import { PayrollNav } from './payroll-nav';

/** Sri Lanka's statutory schemes as tenant rules (editable; not hard-coded in payroll). */
const SRI_LANKA_PRESET: ContributionRuleInput[] = [
  { name: 'EPF (employee 8%)', kind: 'EMPLOYEE_DEDUCTION', rate: '8', sortOrder: 0 },
  { name: 'EPF (employer 12%)', kind: 'EMPLOYER_CONTRIBUTION', rate: '12', sortOrder: 1 },
  { name: 'ETF (employer 3%)', kind: 'EMPLOYER_CONTRIBUTION', rate: '3', sortOrder: 2 },
];

const KIND_LABEL: Record<ContributionKind, string> = {
  EMPLOYEE_DEDUCTION: 'Deducted from pay',
  EMPLOYER_CONTRIBUTION: 'Paid by the business',
};

/** Pay set-up: statutory contributions, salaries, advances. */
export function PayrollSetupPanel() {
  const canManage = usePermission('payroll.manage');
  return (
    <div className="space-y-6">
      <PageHeader
        title="Pay set-up"
        description="Salaries, statutory contributions and advances used by each payroll run."
      />
      <PayrollNav />
      <ContributionsCard canManage={canManage} />
      <SalariesCard canManage={canManage} />
      <AdvancesCard canManage={canManage} />
    </div>
  );
}

// --- Statutory contributions ----------------------------------------------------

function ContributionsCard({ canManage }: { canManage: boolean }) {
  const rules = useContributionRules();
  const create = useCreateContributionRule();
  const update = useUpdateContributionRule();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ContributionKind>('EMPLOYEE_DEDUCTION');
  const [rate, setRate] = useState('');
  const [includesCommission, setIncludesCommission] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const valid = name.trim().length > 0 && isRate(rate) && Number(rate) > 0;

  const addPreset = async () => {
    setFailure(null);
    try {
      for (const rule of SRI_LANKA_PRESET) await create.mutateAsync(rule);
      toast.success('EPF and ETF added');
    } catch (error) {
      setFailure(errorMessage(error));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Statutory contributions</CardTitle>
        <CardDescription>
          Percentages of statutory earnings (basic salary plus allowances marked statutory). Set
          them to what applies to your business.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rules.isError ? (
          <QueryError error={rules.error} onRetry={() => void rules.refetch()} />
        ) : !rules.data ? (
          <Skeleton className="h-24 w-full" />
        ) : rules.data.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-dashed p-4 text-sm">
            <p className="text-muted-foreground">No contributions: payslips have no EPF or ETF.</p>
            {canManage && (
              <Button
                variant="outline"
                disabled={create.isPending}
                onClick={() => void addPreset()}
              >
                {create.isPending && <Loader2 className="animate-spin" aria-hidden />}
                Add Sri Lanka EPF &amp; ETF (8% / 12% / 3%)
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y rounded-lg border">
            {rules.data.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-sm">
                  <span className="font-medium">{r.name}</span> {Number(r.rate)}%
                  <span className="block text-xs text-muted-foreground">
                    {KIND_LABEL[r.kind]}
                    {r.includesCommission && ' · includes commission'}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {!r.isActive && <Badge variant="muted">Off</Badge>}
                  {canManage && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={update.isPending}
                      onClick={() =>
                        update.mutate(
                          { id: r.id, isActive: !r.isActive },
                          { onError: (error) => toast.error(errorMessage(error)) },
                        )
                      }
                    >
                      {r.isActive ? 'Turn off' : 'Turn on'}
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_12rem_6rem_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid) return;
              create.mutate(
                {
                  name: name.trim(),
                  kind,
                  rate,
                  includesCommission,
                  sortOrder: rules.data?.length ?? 0,
                },
                {
                  onSuccess: () => {
                    toast.success('Contribution added');
                    setName('');
                    setRate('');
                    setFailure(null);
                  },
                  onError: (error) => setFailure(errorMessage(error)),
                },
              );
            }}
          >
            <FormField id="contribution-name" label="Name">
              <Input maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <FormField id="contribution-kind" label="Who pays">
              <NativeSelect
                value={kind}
                onChange={(e) => setKind(e.target.value as ContributionKind)}
              >
                <option value="EMPLOYEE_DEDUCTION">{KIND_LABEL.EMPLOYEE_DEDUCTION}</option>
                <option value="EMPLOYER_CONTRIBUTION">{KIND_LABEL.EMPLOYER_CONTRIBUTION}</option>
              </NativeSelect>
            </FormField>
            <FormField id="contribution-rate" label="Rate %">
              <Input
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value.trim())}
              />
            </FormField>
            <Button type="submit" disabled={!valid || create.isPending}>
              <Plus aria-hidden />
              Add
            </Button>
            <div className="flex items-center gap-2 sm:col-span-4">
              <Checkbox
                id="contribution-commission"
                checked={includesCommission}
                onCheckedChange={(v) => setIncludesCommission(v === true)}
              />
              <Label htmlFor="contribution-commission" className="font-normal">
                Also on commission
              </Label>
            </div>
          </form>
        )}
        {failure && <FormAlert>{failure}</FormAlert>}
      </CardContent>
    </Card>
  );
}

// --- Salaries -------------------------------------------------------------------

function SalariesCard({ canManage }: { canManage: boolean }) {
  const ctx = useFormatContext();
  const employees = usePayrollEmployees();
  const [editing, setEditing] = useState<PayrollEmployee | null>(null);
  const fmt = (amount: string) => formatMoney(amount, ctx);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Salaries</CardTitle>
        <CardDescription>
          A new salary applies from its start date; earlier payrolls keep the old one.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {employees.isError ? (
          <QueryError error={employees.error} onRetry={() => void employees.refetch()} />
        ) : !employees.data ? (
          <Skeleton className="h-40 w-full" />
        ) : employees.data.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No staff yet"
            description="Add staff under Staff first."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staff</TableHead>
                <TableHead className="text-right">Basic salary</TableHead>
                <TableHead className="hidden md:table-cell">Allowances &amp; deductions</TableHead>
                {canManage && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.data.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <span className="font-medium">{e.fullName}</span>
                    {e.status === 'INACTIVE' && (
                      <Badge variant="muted" className="ml-2">
                        Inactive
                      </Badge>
                    )}
                    {e.salary && (
                      <span className="block text-xs text-muted-foreground">
                        From {e.salary.effectiveFrom}
                        {!e.salary.statutoryApplies && ' · no EPF/ETF'}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {e.salary ? (
                      fmt(e.salary.basicSalary)
                    ) : (
                      <span className="text-muted-foreground">Not set</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {e.salary?.items.length
                      ? e.salary.items
                          .map(
                            (i) =>
                              `${i.type === 'DEDUCTION' ? '−' : '+'} ${i.name} ${fmt(i.amount)}`,
                          )
                          .join(', ')
                      : '—'}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <Button variant="outline" size="sm" onClick={() => setEditing(e)}>
                        {e.salary ? 'Change' : 'Set salary'}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {editing && <SalaryDialog employee={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

interface ItemDraft {
  type: SalaryItemType;
  name: string;
  amount: string;
  statutory: boolean;
}

function SalaryDialog({ employee, onClose }: { employee: PayrollEmployee; onClose: () => void }) {
  const ctx = useFormatContext();
  const create = useCreateSalaryStructure();
  const current = employee.salary;
  const [effectiveFrom, setEffectiveFrom] = useState(
    () => `${localDate(new Date(), ctx.timeZone).slice(0, 7)}-01`,
  );
  const [basic, setBasic] = useState(current?.basicSalary ?? '');
  const [statutoryApplies, setStatutoryApplies] = useState(current?.statutoryApplies ?? true);
  const [items, setItems] = useState<ItemDraft[]>(
    current?.items.map((i) => ({
      type: i.type,
      name: i.name,
      amount: i.amount,
      statutory: i.statutory,
    })) ?? [],
  );
  const [failure, setFailure] = useState<string | null>(null);
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) &&
    isMoney(basic) &&
    items.every((i) => i.name.trim() && isMoney(i.amount) && Number(i.amount) > 0);
  const setItem = (index: number, patch: Partial<ItemDraft>) =>
    setItems(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Salary for {employee.fullName}</DialogTitle>
          <DialogDescription>
            Monthly amounts. Applies to payrolls ending on or after the start date.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            create.mutate(
              {
                employeeId: employee.id,
                effectiveFrom,
                basicSalary: basic,
                statutoryApplies,
                items: items.map((i) => ({
                  type: i.type,
                  name: i.name.trim(),
                  amount: i.amount,
                  statutory: i.type === 'EARNING' && i.statutory,
                })),
              },
              {
                onSuccess: () => {
                  toast.success('Salary saved');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="salary-from" label="Starts on">
              <Input
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
              />
            </FormField>
            <FormField id="salary-basic" label="Basic salary">
              <Input
                inputMode="decimal"
                value={basic}
                onChange={(e) => setBasic(e.target.value.trim())}
              />
            </FormField>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="salary-statutory"
              checked={statutoryApplies}
              onCheckedChange={(v) => setStatutoryApplies(v === true)}
            />
            <Label htmlFor="salary-statutory" className="font-normal">
              EPF/ETF apply to this person
            </Label>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Fixed allowances and deductions</legend>
            {items.map((item, i) => (
              <div key={i} className="space-y-2 rounded-md border p-3">
                <div className="grid grid-cols-[8rem_1fr_auto] items-end gap-2">
                  <FormField id={`item-type-${i}`} label="Kind">
                    <NativeSelect
                      value={item.type}
                      onChange={(e) => setItem(i, { type: e.target.value as SalaryItemType })}
                    >
                      <option value="EARNING">Allowance</option>
                      <option value="DEDUCTION">Deduction</option>
                    </NativeSelect>
                  </FormField>
                  <FormField id={`item-amount-${i}`} label="Amount">
                    <Input
                      inputMode="decimal"
                      value={item.amount}
                      onChange={(e) => setItem(i, { amount: e.target.value.trim() })}
                    />
                  </FormField>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove line"
                    onClick={() => setItems(items.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <FormField id={`item-name-${i}`} label="Name">
                  <Input
                    maxLength={100}
                    value={item.name}
                    onChange={(e) => setItem(i, { name: e.target.value })}
                  />
                </FormField>
                {item.type === 'EARNING' && (
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`item-statutory-${i}`}
                      checked={item.statutory}
                      onCheckedChange={(v) => setItem(i, { statutory: v === true })}
                    />
                    <Label htmlFor={`item-statutory-${i}`} className="font-normal">
                      Counts for EPF/ETF
                    </Label>
                  </div>
                )}
              </div>
            ))}
            {items.length < 20 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setItems([...items, { type: 'EARNING', name: '', amount: '', statutory: false }])
                }
              >
                <Plus aria-hidden />
                Add line
              </Button>
            )}
          </fieldset>

          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save salary
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Advances -------------------------------------------------------------------

function AdvancesCard({ canManage }: { canManage: boolean }) {
  const ctx = useFormatContext();
  const advances = useAdvances();
  const cancel = useCancelAdvance();
  const [issuing, setIssuing] = useState(false);
  const [cancelling, setCancelling] = useState<EmployeeAdvance | null>(null);
  const fmt = (amount: string) => formatMoney(amount, ctx);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="space-y-1.5">
          <CardTitle className="text-lg">Salary advances</CardTitle>
          <CardDescription>
            Recovered from the next payrolls, in instalments or at once.
          </CardDescription>
        </div>
        {canManage && (
          <Button variant="outline" size="sm" onClick={() => setIssuing(true)}>
            <Plus aria-hidden />
            Advance
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {advances.isError ? (
          <QueryError error={advances.error} onRetry={() => void advances.refetch()} />
        ) : !advances.data ? (
          <Skeleton className="h-24 w-full" />
        ) : advances.data.length === 0 ? (
          <EmptyState icon={HandCoins} title="No advances" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staff</TableHead>
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                {canManage && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {advances.data.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <span className="font-medium">{a.employeeName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {a.issuedOn} · {a.reason}
                      {a.installmentAmount && ` · ${fmt(a.installmentAmount)} a month`}
                    </span>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <AdvanceStatusBadge status={a.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fmt(a.outstanding)}
                    <span className="block text-xs text-muted-foreground">of {fmt(a.amount)}</span>
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      {a.status === 'OPEN' && a.recoveredAmount === '0.00' && (
                        <Button variant="ghost" size="sm" onClick={() => setCancelling(a)}>
                          Cancel
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {issuing && <AdvanceDialog onClose={() => setIssuing(false)} />}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title="Cancel this advance?"
        description="Only for an advance entered by mistake: nothing has been recovered yet."
        confirmLabel="Cancel advance"
        destructive
        onConfirm={() => {
          if (!cancelling) return;
          cancel.mutate(cancelling.id, {
            onSuccess: () => toast.success('Advance cancelled'),
            onError: (error) => toast.error(errorMessage(error)),
          });
          setCancelling(null);
        }}
      />
    </Card>
  );
}

function AdvanceDialog({ onClose }: { onClose: () => void }) {
  const ctx = useFormatContext();
  const employees = usePayrollEmployees();
  const create = useCreateAdvance();
  const [employeeId, setEmployeeId] = useState('');
  const [amount, setAmount] = useState('');
  const [installment, setInstallment] = useState('');
  const [issuedOn, setIssuedOn] = useState(() => localDate(new Date(), ctx.timeZone));
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid =
    Boolean(employeeId) &&
    isMoney(amount) &&
    Number(amount) > 0 &&
    (installment === '' || (isMoney(installment) && Number(installment) > 0)) &&
    reason.trim().length >= 3;

  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Salary advance</DialogTitle>
          <DialogDescription>Money paid ahead, recovered from the next payrolls.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            create.mutate(
              {
                employeeId,
                amount,
                issuedOn,
                reason: reason.trim(),
                installmentAmount: installment || null,
              },
              {
                onSuccess: () => {
                  toast.success('Advance recorded');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="advance-employee" label="Staff member">
            <NativeSelect value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">Choose…</option>
              {employees.data
                ?.filter((e) => e.status === 'ACTIVE')
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName}
                  </option>
                ))}
            </NativeSelect>
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="advance-amount" label="Amount">
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.trim())}
              />
            </FormField>
            <FormField id="advance-installment" label="Recover per month" hint="Empty: all at once">
              <Input
                inputMode="decimal"
                value={installment}
                onChange={(e) => setInstallment(e.target.value.trim())}
              />
            </FormField>
          </div>
          <FormField id="advance-date" label="Paid on">
            <Input type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
          </FormField>
          <FormField id="advance-reason" label="Reason">
            <Textarea maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Record advance
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
