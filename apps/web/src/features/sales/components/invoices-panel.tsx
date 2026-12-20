'use client';

import { INVOICE_STATUSES, type InvoiceStatus } from '@salon/shared';
import { ChevronLeft, ChevronRight, CreditCard, ReceiptText, Search } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { useFormatContext } from '@/lib/session';
import { usePermission, useSessionStore } from '@/stores/session-store';
import { useInvoices } from '../api/use-sales';
import { InvoiceStatusBadge } from './sales-badges';
import { SalesNav } from './sales-nav';

const STATUS_LABEL: Record<InvoiceStatus, string> = {
  ISSUED: 'Balance due',
  PAID: 'Paid',
  VOID: 'Void',
};

/** Invoices: search by number or client, filter by status and business date. */
export function InvoicesPanel() {
  const ctx = useFormatContext();
  const branchId = useSessionStore((s) => s.branchId);
  const canSell = usePermission('sales.create');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<InvoiceStatus | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(search.trim());
  const filtered = Boolean(deferred || status || from || to);
  const invoices = useInvoices({
    page,
    search: deferred || undefined,
    status: status ? [status] : undefined,
    branchId: branchId ?? undefined,
    from: from || undefined,
    to: to || undefined,
  });
  const meta = invoices.data?.meta;
  const resetPage =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales"
        description="Invoices, refunds, the cash drawer and gift vouchers."
        actions={
          canSell && (
            <Button asChild>
              <Link href="/pos">
                <CreditCard aria-hidden />
                New sale
              </Link>
            </Button>
          )
        }
      />
      <SalesNav />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,20rem)_10rem_10rem_10rem]">
        <div className="relative">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search invoices"
            placeholder="Invoice number or client"
            className="pl-9"
            value={search}
            onChange={(e) => resetPage(setSearch)(e.target.value)}
          />
        </div>
        <NativeSelect
          aria-label="Status"
          value={status}
          onChange={(e) => resetPage(setStatus)(e.target.value as InvoiceStatus | '')}
        >
          <option value="">Any status</option>
          {INVOICE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
        <Input
          type="date"
          aria-label="From date"
          value={from}
          onChange={(e) => resetPage(setFrom)(e.target.value)}
        />
        <Input
          type="date"
          aria-label="To date"
          value={to}
          min={from || undefined}
          onChange={(e) => resetPage(setTo)(e.target.value)}
        />
      </div>

      {invoices.isError ? (
        <QueryError error={invoices.error} onRetry={() => void invoices.refetch()} />
      ) : !invoices.data ? (
        <Skeleton className="h-64 w-full" />
      ) : invoices.data.items.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={filtered ? 'No matching invoices' : 'No sales yet'}
          description={
            filtered
              ? 'Try another number, client or date range.'
              : 'Invoices appear here as soon as a sale is charged at the point of sale.'
          }
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead className="hidden md:table-cell">Issued</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.data.items.map((invoice) => (
                  <TableRow key={invoice.id} className="relative">
                    <TableCell className="font-medium whitespace-nowrap">
                      <Link
                        href={`/sales/invoices/${invoice.id}`}
                        className="after:absolute after:inset-0 hover:underline focus-visible:underline focus-visible:outline-none"
                      >
                        {invoice.number}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {invoice.customer?.fullName ?? invoice.guestName ?? (
                        <span className="text-muted-foreground">Walk-in</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                      {formatDateTime(invoice.issuedAt, ctx)}
                    </TableCell>
                    <TableCell>
                      <InvoiceStatusBadge status={invoice.status} />
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {formatMoney(invoice.total, ctx)}
                      {invoice.status === 'ISSUED' && (
                        <span className="block text-xs text-warning-foreground">
                          {formatMoney(invoice.balanceDue, ctx)} due
                        </span>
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
    </div>
  );
}
