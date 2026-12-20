'use client';

import {
  CASH_MOVEMENT_TYPES,
  type CashDrawerSession,
  type CashMovementType,
  compareMoney,
  isMoney,
  subtractMoney,
} from '@salon/shared';
import { ChevronLeft, ChevronRight, Landmark, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext, useWorkingBranch } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  useCloseDrawer,
  useCurrentDrawer,
  useDrawerMovement,
  useDrawerSessions,
  useOpenDrawer,
} from '../api/use-sales';
import { MOVEMENT_LABEL } from './sales-badges';
import { SalesNav } from './sales-nav';

/**
 * The branch's cash drawer (G-4): open with a float, record cash put in or
 * taken out, and close the day by counting the drawer against what the
 * system expects.
 */
export function CashDrawerPanel() {
  const branch = useWorkingBranch();
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const canManage = usePermission('cash-drawer.manage');
  const current = useCurrentDrawer(branch?.id ?? null);
  const [page, setPage] = useState(1);
  const history = useDrawerSessions({ branchId: branch?.id ?? null, page });
  const [moving, setMoving] = useState(false);
  const [closing, setClosing] = useState(false);

  if (!branch) {
    return (
      <EmptyState icon={Landmark} title="No branch" description="You have no branch access." />
    );
  }
  const session = current.data;
  const meta = history.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cash drawer"
        description={`${branch.name}: float, cash in and out, day-end count.`}
      />
      <SalesNav />

      {current.isError ? (
        <QueryError error={current.error} onRetry={() => void current.refetch()} />
      ) : current.data === undefined ? (
        <Skeleton className="h-48 w-full" />
      ) : session ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-lg">
                Drawer open <Badge variant="success">Open</Badge>
              </CardTitle>
              <CardDescription>
                Since {formatDateTime(session.openedAt, ctx)} · {session.openedBy ?? '—'}
              </CardDescription>
            </div>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setMoving(true)}>
                  Cash in / out
                </Button>
                <Button onClick={() => setClosing(true)}>Close the day</Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <DrawerFigures session={session} />
            {session.movements.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Cash in and out</h3>
                <ul className="divide-y rounded-lg border text-sm">
                  {session.movements.map((m) => (
                    <li key={m.id} className="flex justify-between gap-2 px-3 py-2">
                      <span>
                        {MOVEMENT_LABEL[m.type]} · {m.reason}
                        <span className="block text-xs text-muted-foreground">
                          {formatDateTime(m.createdAt, ctx)} · {m.createdBy ?? '—'}
                        </span>
                      </span>
                      <span className="tabular-nums">
                        {m.type === 'PAY_OUT' ? `−${fmt(m.amount)}` : fmt(m.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      ) : canManage ? (
        <OpenDrawerCard branchId={branch.id} />
      ) : (
        <EmptyState
          icon={Landmark}
          title="The drawer is closed"
          description="Front desk staff open it with the day's float."
        />
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Past days</h2>
        {history.isError ? (
          <QueryError error={history.error} onRetry={() => void history.refetch()} />
        ) : !history.data ? (
          <Skeleton className="h-40 w-full" />
        ) : history.data.items.filter((s) => s.status === 'CLOSED').length === 0 ? (
          <p className="text-sm text-muted-foreground">No closed days yet.</p>
        ) : (
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead className="text-right">Expected</TableHead>
                  <TableHead className="text-right">Counted</TableHead>
                  <TableHead className="text-right">Difference</TableHead>
                  <TableHead className="hidden md:table-cell">Closed by</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.data.items
                  .filter((s) => s.status === 'CLOSED')
                  .map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="whitespace-nowrap">{s.businessDate}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmt(s.expectedCash)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {s.countedCash ? fmt(s.countedCash) : '—'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Difference value={s.difference} />
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">
                        {s.closedBy ?? '—'}
                        {s.closeNote && <span className="block text-xs">{s.closeNote}</span>}
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </Card>
        )}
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
      </section>

      {moving && session && <MovementDialog session={session} onClose={() => setMoving(false)} />}
      {closing && session && <CloseDialog session={session} onClose={() => setClosing(false)} />}
    </div>
  );
}

function Difference({ value }: { value: string | null }) {
  const ctx = useFormatContext();
  if (value === null) return <>—</>;
  const sign = compareMoney(value.replace('-', ''), '0') === 0 ? 0 : value.startsWith('-') ? -1 : 1;
  const abs = formatMoney(value.replace('-', ''), ctx);
  return (
    <span className={sign < 0 ? 'text-destructive' : sign > 0 ? 'text-info' : 'text-success'}>
      {sign < 0 ? `−${abs} short` : sign > 0 ? `+${abs} over` : 'Exact'}
    </span>
  );
}

function DrawerFigures({ session }: { session: CashDrawerSession }) {
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const rows: [string, string, boolean][] = [
    ['Opening float', session.openingFloat, false],
    ['Cash sales', session.cashReceived, false],
    ['Cash refunds', session.cashRefunded, true],
    ['Cash in', session.payIns, false],
    ['Cash out', session.payOuts, true],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
      {rows.map(([label, amount, minus]) => (
        <div key={label} className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">
            {minus && amount !== '0.00' ? `−${fmt(amount)}` : fmt(amount)}
          </dd>
        </div>
      ))}
      <div className="flex justify-between gap-2 border-t pt-1 font-semibold sm:col-span-2">
        <dt>Expected in the drawer</dt>
        <dd className="tabular-nums">{fmt(session.expectedCash)}</dd>
      </div>
    </dl>
  );
}

function OpenDrawerCard({ branchId }: { branchId: string }) {
  const open = useOpenDrawer();
  const [float, setFloat] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = isMoney(float);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Open the drawer</CardTitle>
        <CardDescription>
          Count the float (the change in the drawer) to start the day.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            open.mutate(
              { branchId, openingFloat: float },
              {
                onSuccess: () => toast.success('Drawer opened'),
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="drawer-float" label="Opening float" className="sm:w-48">
            <Input
              inputMode="decimal"
              value={float}
              onChange={(e) => setFloat(e.target.value.trim())}
            />
          </FormField>
          <Button type="submit" disabled={!valid || open.isPending}>
            {open.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Open drawer
          </Button>
        </form>
        {failure && <FormAlert className="mt-3">{failure}</FormAlert>}
      </CardContent>
    </Card>
  );
}

function MovementDialog({ session, onClose }: { session: CashDrawerSession; onClose: () => void }) {
  const move = useDrawerMovement();
  const [type, setType] = useState<CashMovementType>('PAY_OUT');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = isMoney(amount) && compareMoney(amount, '0') > 0 && reason.trim().length >= 3;
  return (
    <Dialog open onOpenChange={(o) => !o && !move.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cash in or out</DialogTitle>
          <DialogDescription>
            For cash that is not a sale: change added, petty cash, a bank drop.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            move.mutate(
              { sessionId: session.id, type, amount, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success('Recorded');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <FormField id="move-type" label="Type">
              <NativeSelect
                value={type}
                onChange={(e) => setType(e.target.value as CashMovementType)}
              >
                {CASH_MOVEMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {MOVEMENT_LABEL[t]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="move-amount" label="Amount">
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.trim())}
              />
            </FormField>
          </div>
          <FormField id="move-reason" label="Reason">
            <Input maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || move.isPending}>
              {move.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Record
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CloseDialog({ session, onClose }: { session: CashDrawerSession; onClose: () => void }) {
  const ctx = useFormatContext();
  const close = useCloseDrawer();
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = isMoney(counted);
  const difference = valid ? subtractMoney(counted, session.expectedCash) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && !close.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Close the day</DialogTitle>
          <DialogDescription>
            Count the cash in the drawer. The system expects{' '}
            <span className="font-semibold text-foreground">
              {formatMoney(session.expectedCash, ctx)}
            </span>
            .
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            close.mutate(
              { sessionId: session.id, countedCash: counted, note: note.trim() || null },
              {
                onSuccess: () => {
                  toast.success('Day closed');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="close-counted" label="Counted cash">
            <Input
              autoFocus
              inputMode="decimal"
              value={counted}
              onChange={(e) => setCounted(e.target.value.trim())}
            />
          </FormField>
          {difference !== null && (
            <p className="text-sm" aria-live="polite">
              <Difference value={difference} />
            </p>
          )}
          <FormField id="close-note" label="Note (optional)" hint="E.g. why the count differs.">
            <Textarea maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || close.isPending}>
              {close.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Close drawer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
