'use client';

import {
  ATTACHMENT_CONTENT_TYPES,
  type BranchOption,
  EXPENSE_PAYMENT_METHOD_LABELS,
  EXPENSE_PAYMENT_METHODS,
  type Expense,
  type ExpensePaymentMethod,
  type ExportFormat,
  localDate,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_EXPENSE,
} from '@salon/shared';
import {
  Ban,
  Download,
  FileText,
  ImageIcon,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Tags,
  Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { Pager } from '@/features/inventory/components/inventory-bits';
import { errorMessage } from '@/lib/form-errors';
import { formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { usePermission, useSessionStore } from '@/stores/session-store';
import {
  type ExpenseInput,
  openReceipt,
  useAddReceipt,
  useCreateExpense,
  useCreateExpenseCategory,
  useExpense,
  useExpenseCategories,
  useExpenses,
  useExpenseTotals,
  useExportExpenses,
  useRemoveReceipt,
  useUpdateExpense,
  useUpdateExpenseCategory,
  useVoidExpense,
} from '../api/use-expenses';

const EMPTY_BRANCHES: readonly BranchOption[] = [];
const ACCEPT = ATTACHMENT_CONTENT_TYPES.join(',');

/**
 * Expenses (Phase 7): rent, bills and other running costs, with receipts.
 * They feed the profit and loss report. A mistake is voided, not deleted, so
 * the audit trail keeps it.
 */
export function ExpensesPage() {
  const ctx = useFormatContext();
  const canManage = usePermission('expenses.manage');
  const canExport = usePermission('reports.export');
  const headerBranch = useSessionStore((s) => s.branchId);
  const today = localDate(new Date(), ctx.timeZone);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [categoryId, setCategoryId] = useState('');
  const [showVoid, setShowVoid] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const filter = {
    branchId: headerBranch ?? undefined,
    categoryId: categoryId || undefined,
    from: from || undefined,
    to: to || undefined,
  };
  const categories = useExpenseCategories();
  const expenses = useExpenses({
    ...filter,
    status: showVoid ? undefined : 'ACTIVE',
    page,
    pageSize: 25,
  });
  const totals = useExpenseTotals(filter);
  const exporter = useExportExpenses();
  const runExport = (format: ExportFormat) =>
    exporter.mutate(
      { ...filter, status: showVoid ? undefined : 'ACTIVE', format },
      { onError: (error) => toast.error(errorMessage(error)) },
    );
  const reset = () => setPage(1);

  const newButton = canManage && (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden />
      New expense
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        description="Running costs such as rent, bills and repairs, with their receipts."
        actions={
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <Button variant="outline" onClick={() => setCategoriesOpen(true)}>
                <Tags aria-hidden />
                Categories
              </Button>
            )}
            {canExport && (
              <>
                <Button
                  variant="outline"
                  disabled={exporter.isPending}
                  onClick={() => runExport('csv')}
                >
                  <Download aria-hidden />
                  CSV
                </Button>
                <Button
                  variant="outline"
                  disabled={exporter.isPending}
                  onClick={() => runExport('xlsx')}
                >
                  <Download aria-hidden />
                  Excel
                </Button>
              </>
            )}
            {newButton}
          </div>
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="expense-from">From</Label>
          <Input
            id="expense-from"
            type="date"
            value={from}
            max={today}
            onChange={(e) => {
              setFrom(e.target.value);
              reset();
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-to">To</Label>
          <Input
            id="expense-to"
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              setTo(e.target.value);
              reset();
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="expense-category-filter">Category</Label>
          <NativeSelect
            id="expense-category-filter"
            className="w-48"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              reset();
            }}
          >
            <option value="">All categories</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex h-10 items-center gap-2">
          <Checkbox
            id="expense-show-void"
            checked={showVoid}
            onCheckedChange={(c) => {
              setShowVoid(c === true);
              reset();
            }}
          />
          <Label htmlFor="expense-show-void">Show voided</Label>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          label="Total"
          icon={Receipt}
          value={totals.data ? formatMoney(totals.data.amount, ctx) : null}
          hint="Voided expenses are not counted"
        />
        <StatCard
          label="Expenses"
          icon={Receipt}
          value={totals.data ? String(totals.data.count) : null}
        />
      </div>

      {expenses.isError ? (
        <QueryError error={expenses.error} onRetry={() => void expenses.refetch()} />
      ) : !expenses.data ? (
        <Skeleton className="h-64 w-full" />
      ) : expenses.data.items.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No expenses in this period"
          description="Record rent, bills and other costs to see your real profit."
          action={newButton || undefined}
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="hidden md:table-cell">Category</TableHead>
                  <TableHead className="hidden lg:table-cell">Branch</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.data.items.map((e) => (
                  <TableRow key={e.id} className={e.status === 'VOID' ? 'opacity-60' : undefined}>
                    <TableCell className="whitespace-nowrap">{e.expenseDate}</TableCell>
                    <TableCell>
                      <span className="font-medium">{e.description}</span>
                      {e.status === 'VOID' && (
                        <Badge variant="muted" className="ml-2">
                          Void
                        </Badge>
                      )}
                      {e.attachments.length > 0 && (
                        <Paperclip
                          className="ml-2 inline size-3.5 text-muted-foreground"
                          aria-label={`${e.attachments.length} receipt(s)`}
                        />
                      )}
                      {e.payee && (
                        <span className="block text-xs text-muted-foreground">{e.payee}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {e.category.name}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">
                      {e.branch.name}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${e.status === 'VOID' ? 'line-through' : ''}`}
                    >
                      {formatMoney(e.amount, ctx)}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Open ${e.description}`}
                        onClick={() => setEditing(e)}
                      >
                        {canManage && e.status === 'ACTIVE' ? <Pencil /> : <FileText />}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pager meta={expenses.data.meta} page={page} onPage={setPage} />
        </>
      )}

      {editing && (
        <ExpenseDialog
          key={editing === 'new' ? 'new' : editing.id}
          expense={editing === 'new' ? null : editing}
          canManage={canManage}
          onClose={() => setEditing(null)}
          onCreated={(e) => setEditing(e)}
        />
      )}
      {categoriesOpen && <CategoriesDialog onClose={() => setCategoriesOpen(false)} />}
    </div>
  );
}

function ExpenseDialog({
  expense,
  canManage,
  onClose,
  onCreated,
}: {
  expense: Expense | null;
  canManage: boolean;
  onClose: () => void;
  /** After saving a new expense the dialog stays open on it, to add receipts. */
  onCreated: (expense: Expense) => void;
}) {
  const ctx = useFormatContext();
  const branches = useSessionStore((s) => s.me?.branches ?? EMPTY_BRANCHES);
  const headerBranch = useSessionStore((s) => s.branchId);
  const categories = useExpenseCategories();
  const create = useCreateExpense();
  const update = useUpdateExpense();
  const editable = canManage && (!expense || expense.status === 'ACTIVE');
  const pending = create.isPending || update.isPending;
  const today = localDate(new Date(), ctx.timeZone);
  const [form, setForm] = useState({
    branchId: expense?.branch.id ?? headerBranch ?? branches[0]?.id ?? '',
    categoryId: expense?.category.id ?? '',
    expenseDate: expense?.expenseDate ?? today,
    description: expense?.description ?? '',
    amount: expense?.amount ?? '',
    paymentMethod: (expense?.paymentMethod ?? 'CASH') as ExpensePaymentMethod,
    payee: expense?.payee ?? '',
    reference: expense?.reference ?? '',
    notes: expense?.notes ?? '',
  });
  const [failure, setFailure] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });
  const activeCategories = (categories.data ?? []).filter(
    (c) => c.isActive || c.id === form.categoryId,
  );
  const valid =
    form.branchId &&
    form.categoryId &&
    form.expenseDate &&
    form.description.trim() &&
    /^\d+(\.\d{1,2})?$/.test(form.amount.trim()) &&
    Number(form.amount) > 0;

  const submit = () => {
    const blank = (v: string) => v.trim() || null;
    const input: ExpenseInput = {
      branchId: form.branchId,
      categoryId: form.categoryId,
      expenseDate: form.expenseDate,
      description: form.description.trim(),
      amount: form.amount.trim(),
      paymentMethod: form.paymentMethod,
      payee: blank(form.payee),
      reference: blank(form.reference),
      notes: blank(form.notes),
    };
    setFailure(null);
    if (expense) {
      update.mutate(
        { id: expense.id, ...input },
        {
          onSuccess: () => {
            toast.success('Expense updated');
            onClose();
          },
          onError: (error) => setFailure(errorMessage(error)),
        },
      );
    } else {
      create.mutate(input, {
        onSuccess: (created) => {
          toast.success('Expense recorded. You can attach the receipt now.');
          onCreated(created);
        },
        onError: (error) => setFailure(errorMessage(error)),
      });
    }
  };

  const title = !expense ? 'New expense' : editable ? 'Edit expense' : 'Expense';
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {expense?.status === 'VOID'
              ? `Voided by ${expense.voidedByName ?? 'someone'}: ${expense.voidReason ?? ''}`
              : 'Counted in the profit and loss report on its date.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && editable) submit();
          }}
        >
          <fieldset disabled={!editable || pending} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="expense-date" label="Date">
                <Input
                  type="date"
                  max={today}
                  value={form.expenseDate}
                  onChange={set('expenseDate')}
                />
              </FormField>
              <FormField id="expense-amount" label="Amount">
                <Input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={form.amount}
                  onChange={set('amount')}
                />
              </FormField>
            </div>
            <FormField id="expense-description" label="Description">
              <Input
                autoFocus={!expense}
                maxLength={255}
                placeholder="e.g. Electricity bill for December"
                value={form.description}
                onChange={set('description')}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="expense-category" label="Category">
                <NativeSelect value={form.categoryId} onChange={set('categoryId')}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="expense-branch" label="Branch">
                <NativeSelect value={form.branchId} onChange={set('branchId')}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="expense-method" label="Paid by">
                <NativeSelect value={form.paymentMethod} onChange={set('paymentMethod')}>
                  {EXPENSE_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {EXPENSE_PAYMENT_METHOD_LABELS[m]}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="expense-payee" label="Paid to (optional)">
                <Input maxLength={150} value={form.payee} onChange={set('payee')} />
              </FormField>
            </div>
            <FormField id="expense-reference" label="Bill or receipt number (optional)">
              <Input maxLength={100} value={form.reference} onChange={set('reference')} />
            </FormField>
            <FormField id="expense-notes" label="Notes (optional)">
              <Textarea rows={2} maxLength={1000} value={form.notes} onChange={set('notes')} />
            </FormField>
          </fieldset>
          {failure && <FormAlert>{failure}</FormAlert>}
          {expense && <Receipts expense={expense} canManage={editable} />}
          <DialogFooter className="gap-2 sm:justify-between">
            {expense && editable ? (
              <Button type="button" variant="ghost" onClick={() => setVoiding(true)}>
                <Ban aria-hidden />
                Void
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
                {editable ? 'Cancel' : 'Close'}
              </Button>
              {editable && (
                <Button type="submit" disabled={!valid || pending}>
                  {pending && <Loader2 className="animate-spin" aria-hidden />}
                  {expense ? 'Save' : 'Record expense'}
                </Button>
              )}
            </div>
          </DialogFooter>
        </form>
        {voiding && expense && (
          <VoidDialog expense={expense} onClose={() => setVoiding(false)} onDone={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Receipts({ expense: initial, canManage }: { expense: Expense; canManage: boolean }) {
  // The latest copy, so receipts show as soon as they are added or removed.
  const expense = useExpense(initial.id).data ?? initial;
  const add = useAddReceipt();
  const remove = useRemoveReceipt();
  const input = useRef<HTMLInputElement>(null);
  const full = expense.attachments.length >= MAX_ATTACHMENTS_PER_EXPENSE;

  const upload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      toast.error('Receipts can be at most 5 MB. Try a smaller photo or a PDF.');
      return;
    }
    add.mutate(
      { id: expense.id, file },
      {
        onSuccess: () => toast.success('Receipt attached'),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };
  const open = (attachmentId: string) =>
    openReceipt(expense.id, attachmentId).catch((error: unknown) =>
      toast.error(errorMessage(error)),
    );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Receipts</p>
        {canManage && (
          <>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                upload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={full || add.isPending}
              onClick={() => input.current?.click()}
            >
              {add.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Paperclip aria-hidden />
              )}
              Attach
            </Button>
          </>
        )}
      </div>
      {expense.attachments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No receipt yet. Photos (JPEG, PNG, WebP) or PDFs up to 5 MB.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {expense.attachments.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              {a.contentType === 'application/pdf' ? (
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              ) : (
                <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left font-medium hover:underline"
                onClick={() => void open(a.id)}
              >
                {a.fileName}
              </button>
              <span className="shrink-0 text-xs text-muted-foreground">
                {Math.max(1, Math.round(a.sizeBytes / 1024))} KB
              </span>
              {canManage && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${a.fileName}`}
                  disabled={remove.isPending}
                  onClick={() =>
                    remove.mutate(
                      { id: expense.id, attachmentId: a.id },
                      { onError: (error) => toast.error(errorMessage(error)) },
                    )
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function VoidDialog({
  expense,
  onClose,
  onDone,
}: {
  expense: Expense;
  onClose: () => void;
  onDone: () => void;
}) {
  const voidExpense = useVoidExpense();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = reason.trim().length >= 3;
  return (
    <Dialog open onOpenChange={(open) => !open && !voidExpense.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void this expense?</DialogTitle>
          <DialogDescription>
            It stays on record, marked void, and drops out of the reports. This can&apos;t be
            undone; record it again if needed.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            voidExpense.mutate(
              { id: expense.id, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success('Expense voided');
                  onClose();
                  onDone();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="void-reason" label="Reason">
            <Input
              autoFocus
              maxLength={255}
              placeholder="e.g. Entered twice"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!valid || voidExpense.isPending}>
              {voidExpense.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Void expense
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const categories = useExpenseCategories();
  const create = useCreateExpenseCategory();
  const update = useUpdateExpenseCategory();
  const [name, setName] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const fail = (error: unknown) => setFailure(errorMessage(error));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Expense categories</DialogTitle>
          <DialogDescription>
            Retired categories stay on past expenses but can&apos;t be picked for new ones.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            setFailure(null);
            create.mutate({ name: name.trim() }, { onSuccess: () => setName(''), onError: fail });
          }}
        >
          <Input
            aria-label="New category name"
            placeholder="New category"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={!name.trim() || create.isPending}>
            Add
          </Button>
        </form>
        {failure && <FormAlert>{failure}</FormAlert>}
        {!categories.data ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <ul className="divide-y rounded-md border">
            {categories.data.map((c) => (
              <li key={c.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                {renaming?.id === c.id ? (
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setFailure(null);
                      update.mutate(
                        { id: c.id, name: renaming.name.trim() },
                        { onSuccess: () => setRenaming(null), onError: fail },
                      );
                    }}
                  >
                    <Input
                      autoFocus
                      aria-label={`New name for ${c.name}`}
                      maxLength={100}
                      value={renaming.name}
                      onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                    />
                    <Button type="submit" size="sm" disabled={!renaming.name.trim()}>
                      Save
                    </Button>
                  </form>
                ) : (
                  <>
                    <span
                      className={`flex-1 ${c.isActive ? '' : 'text-muted-foreground line-through'}`}
                    >
                      {c.name}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Rename ${c.name}`}
                      onClick={() => setRenaming({ id: c.id, name: c.name })}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        update.mutate({ id: c.id, isActive: !c.isActive }, { onError: fail })
                      }
                    >
                      {c.isActive ? 'Retire' : 'Restore'}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
