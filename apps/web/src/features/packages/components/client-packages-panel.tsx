'use client';

import {
  CUSTOMER_PACKAGE_STATUSES,
  type CustomerPackage,
  type CustomerPackageStatus,
} from '@salon/shared';
import { ChevronLeft, ChevronRight, Loader2, Search, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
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
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  useCancelPackage,
  useCustomerPackage,
  useCustomerPackages,
  useExtendPackage,
} from '../api/use-packages';
import { HOLDING_STATUS_LABEL, PackageStatusBadge } from './benefit-badges';
import { BenefitsNav } from './benefits-nav';

/** Packages clients bought: sessions left, expiry, and what was used when. */
export function ClientPackagesPanel() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CustomerPackageStatus | ''>('ACTIVE');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const deferred = useDeferredValue(search.trim());
  const held = useCustomerPackages({
    page,
    search: deferred || undefined,
    status: status || undefined,
  });
  const meta = held.data?.meta;
  const filtered = Boolean(deferred || status);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Packages & loyalty"
        description="Prepaid service packages, memberships and loyalty points."
      />
      <BenefitsNav />

      <div className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_12rem]">
        <div className="relative">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search clients' packages"
            placeholder="Client or package"
            className="pl-9"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <NativeSelect
          aria-label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as CustomerPackageStatus | '');
            setPage(1);
          }}
        >
          <option value="">Any status</option>
          {CUSTOMER_PACKAGE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {HOLDING_STATUS_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
      </div>

      {held.isError ? (
        <QueryError error={held.error} onRetry={() => void held.refetch()} />
      ) : !held.data ? (
        <Skeleton className="h-64 w-full" />
      ) : held.data.items.length === 0 ? (
        <EmptyState
          icon={UserRound}
          title={filtered ? 'No matching packages' : 'No packages sold yet'}
          description={
            filtered
              ? 'Try another client, package or status.'
              : 'Packages appear here once they are sold at the point of sale.'
          }
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead>Package</TableHead>
                  <TableHead className="hidden md:table-cell">Sessions left</TableHead>
                  <TableHead className="hidden sm:table-cell">Expires</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {held.data.items.map((p) => (
                  <TableRow key={p.id} className="relative">
                    <TableCell className="font-medium">
                      <button
                        type="button"
                        onClick={() => setOpen(p.id)}
                        className="text-left after:absolute after:inset-0 hover:underline focus-visible:underline focus-visible:outline-none"
                      >
                        {p.customer.fullName}
                      </button>
                    </TableCell>
                    <TableCell>{p.name}</TableCell>
                    <TableCell className="hidden md:table-cell">{sessionsLeft(p)}</TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">
                      {p.expiresOn ?? 'No expiry'}
                    </TableCell>
                    <TableCell>
                      <PackageStatusBadge held={p} />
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

      {open && <ClientPackageDialog id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** "Haircut 3 of 5, Massage 1 of 2". */
export const sessionsLeft = (p: CustomerPackage): string =>
  p.items.map((i) => `${i.serviceName} ${i.remaining} of ${i.quantity}`).join(', ');

/** One client's package: sessions, the usage history, and the manager's actions. */
export function ClientPackageDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const ctx = useFormatContext();
  const canManage = usePermission('packages.manage');
  const canSeeSales = usePermission('sales.view');
  const held = useCustomerPackage(id);
  const [action, setAction] = useState<'extend' | 'cancel' | null>(null);
  const p = held.data;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{p ? p.name : 'Package'}</DialogTitle>
          <DialogDescription>
            {p
              ? `${p.customer.fullName} · bought ${p.purchasedOn} for ${formatMoney(p.price, ctx)}`
              : 'Loading…'}
          </DialogDescription>
        </DialogHeader>
        {held.isError ? (
          <QueryError error={held.error} onRetry={() => void held.refetch()} />
        ) : !p ? (
          <Skeleton className="h-40 w-full" />
        ) : action ? (
          <HoldingAction
            id={p.id}
            action={action}
            expiresOn={p.expiresOn}
            onDone={() => setAction(null)}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <PackageStatusBadge held={p} />
              <span className="text-muted-foreground">
                {p.expiresOn ? `Expires ${p.expiresOn}` : 'No expiry'}
              </span>
              {canSeeSales && (
                <Link
                  href={`/sales/invoices/${p.soldInvoice.id}`}
                  className="text-muted-foreground underline"
                >
                  {p.soldInvoice.number}
                </Link>
              )}
            </div>
            {p.cancelReason && <FormAlert tone="info">Cancelled: {p.cancelReason}</FormAlert>}
            <ul className="divide-y rounded-lg border" aria-label="Sessions">
              {p.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>{item.serviceName}</span>
                  <span className="text-sm tabular-nums">
                    <span className="font-semibold">{item.remaining}</span> of {item.quantity} left
                  </span>
                </li>
              ))}
            </ul>
            <section className="space-y-2">
              <h3 className="text-sm font-medium">Sessions used</h3>
              {p.usages.length === 0 ? (
                <p className="text-sm text-muted-foreground">None yet.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {p.usages.map((u) => (
                    <li key={u.id} className="flex justify-between gap-2">
                      <span>
                        {u.type === 'RESTORE' ? 'Given back: ' : ''}
                        {u.serviceName}
                        {u.employeeName && ` · ${u.employeeName}`}
                        {u.invoice && ` · ${u.invoice.number}`}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {formatDateTime(u.createdAt, ctx, { dateStyle: 'medium' })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {canManage && p.status === 'ACTIVE' && (
              <DialogFooter>
                <Button variant="outline" onClick={() => setAction('cancel')}>
                  Cancel package
                </Button>
                <Button onClick={() => setAction('extend')}>Change expiry</Button>
              </DialogFooter>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function HoldingAction({
  id,
  action,
  expiresOn,
  onDone,
}: {
  id: string;
  action: 'extend' | 'cancel';
  expiresOn: string | null;
  onDone: () => void;
}) {
  const extend = useExtendPackage();
  const cancel = useCancelPackage();
  const pending = extend.isPending || cancel.isPending;
  const [date, setDate] = useState(expiresOn ?? '');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = reason.trim().length > 0;

  const submit = () => {
    const options = {
      onSuccess: () => {
        toast.success(action === 'extend' ? 'Expiry changed' : 'Package cancelled');
        onDone();
      },
      onError: (error: unknown) => setFailure(errorMessage(error)),
    };
    if (action === 'extend') {
      extend.mutate({ id, expiresOn: date || null, reason: reason.trim() }, options);
    } else {
      cancel.mutate({ id, reason: reason.trim() }, options);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) submit();
      }}
    >
      {action === 'extend' ? (
        <FormField id="package-expiry" label="Expires on" hint="Leave empty for no expiry.">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
      ) : (
        <FormAlert tone="info">
          The sessions left are forfeited. To pay money back, refund the sale instead.
        </FormAlert>
      )}
      <FormField id="package-reason" label="Reason" hint="Kept in the audit log.">
        <Input
          autoFocus
          maxLength={255}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
      {failure && <FormAlert>{failure}</FormAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>
          Back
        </Button>
        <Button
          type="submit"
          variant={action === 'cancel' ? 'destructive' : 'default'}
          disabled={!valid || pending}
        >
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {action === 'extend' ? 'Save expiry' : 'Cancel package'}
        </Button>
      </DialogFooter>
    </form>
  );
}
