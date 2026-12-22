'use client';

import {
  BOOKING_DEPOSIT_STATUS_LABELS,
  BOOKING_DEPOSIT_STATUSES,
  type BookingDeposit,
  type BookingDepositStatus,
  compareMoney,
  formatBookingReference,
} from '@salon/shared';
import { ChevronLeft, ChevronRight, Globe, Loader2, Search } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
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
import { SalesNav } from '@/features/sales/components/sales-nav';
import { errorMessage } from '@/lib/form-errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import { useDeposits, useRefundDeposit } from '../api/use-online-booking';

const STATUS_TONE: Record<
  BookingDepositStatus,
  'success' | 'warning' | 'muted' | 'destructive' | 'info'
> = {
  PENDING: 'warning',
  PAID: 'success',
  FAILED: 'destructive',
  EXPIRED: 'muted',
  REFUNDED: 'info',
};

/**
 * Sales → Deposits (Phase 9): deposits clients paid online when booking,
 * what was used at the till, and refunds of what is left (paid back through
 * the payment provider, recorded here).
 */
export function DepositsPanel() {
  const ctx = useFormatContext();
  const canRefund = usePermission('sales.refund');
  const [search, setSearch] = useState(useSearchParams().get('search') ?? '');
  const [status, setStatus] = useState<BookingDepositStatus | ''>('');
  const [page, setPage] = useState(1);
  const [refunding, setRefunding] = useState<BookingDeposit | null>(null);
  const deferred = useDeferredValue(search.trim());
  const deposits = useDeposits({
    page,
    search: deferred || undefined,
    status: status || undefined,
  });
  const meta = deposits.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Online deposits"
        description="Paid by clients when booking online. Use them at the till as “Online deposit”."
      />
      <SalesNav />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_12rem]">
        <div className="relative">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search deposits"
            placeholder="Booking reference or client"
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
            setStatus(e.target.value as BookingDepositStatus | '');
            setPage(1);
          }}
        >
          <option value="">Any status</option>
          {BOOKING_DEPOSIT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {BOOKING_DEPOSIT_STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
      </div>

      {deposits.isError ? (
        <QueryError error={deposits.error} onRetry={() => void deposits.refetch()} />
      ) : !deposits.data ? (
        <Skeleton className="h-64 w-full" />
      ) : deposits.data.items.length === 0 ? (
        <EmptyState
          icon={Globe}
          title={deferred || status ? 'No matching deposits' : 'No online deposits yet'}
          description="Turn deposits on in Settings → Online booking."
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Booking</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Left</TableHead>
                  <TableHead className="sr-only">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deposits.data.items.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono">{formatBookingReference(d.reference)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(d.appointmentStartsAt, ctx)}
                      </span>
                    </TableCell>
                    <TableCell>{d.customer.fullName}</TableCell>
                    <TableCell>
                      <Badge variant={STATUS_TONE[d.status]}>
                        {BOOKING_DEPOSIT_STATUS_LABELS[d.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {formatMoney(d.remaining, ctx)}
                      <span className="block text-xs text-muted-foreground">
                        of {formatMoney(d.amount, ctx)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {canRefund && d.status === 'PAID' && compareMoney(d.remaining, '0') > 0 && (
                        <Button variant="ghost" size="sm" onClick={() => setRefunding(d)}>
                          Refund
                        </Button>
                      )}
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
      {refunding && <RefundDialog deposit={refunding} onClose={() => setRefunding(null)} />}
    </div>
  );
}

function RefundDialog({ deposit, onClose }: { deposit: BookingDeposit; onClose: () => void }) {
  const ctx = useFormatContext();
  const refund = useRefundDeposit();
  const [reference, setReference] = useState('');
  return (
    <Dialog open onOpenChange={(open) => !open && !refund.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record a refund</DialogTitle>
          <DialogDescription>
            Refund {formatMoney(deposit.remaining, ctx)} to {deposit.customer.fullName} in the
            payment provider’s dashboard first, then record it here. What was already used at the
            till is refunded through its invoice.
          </DialogDescription>
        </DialogHeader>
        <FormField id="refund-ref" label="Refund reference (optional)">
          <Input maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
        </FormField>
        {refund.isError && <FormAlert>{errorMessage(refund.error)}</FormAlert>}
        <DialogFooter>
          <Button variant="outline" disabled={refund.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={refund.isPending}
            onClick={() =>
              refund.mutate(
                { id: deposit.id, reference: reference.trim() || null },
                {
                  onSuccess: () => {
                    toast.success('Refund recorded');
                    onClose();
                  },
                },
              )
            }
          >
            {refund.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Record refund
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
