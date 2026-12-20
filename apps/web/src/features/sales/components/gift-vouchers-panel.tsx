'use client';

import {
  GIFT_VOUCHER_STATUSES,
  type GiftVoucherStatus,
  type GiftVoucherTransactionType,
} from '@salon/shared';
import { ChevronLeft, ChevronRight, Gift, Search } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { useGiftVouchers, useVoucherLookup } from '../api/use-sales';
import { formatVoucherCode, VoucherStatusBadge } from './sales-badges';
import { SalesNav } from './sales-nav';

const STATUS_LABEL: Record<GiftVoucherStatus, string> = {
  PENDING: 'Awaiting payment',
  ACTIVE: 'Active',
  VOID: 'Void',
};

const TRANSACTION_LABEL: Record<GiftVoucherTransactionType, string> = {
  ISSUE: 'Sold',
  REDEEM: 'Used',
  RESTORE: 'Returned',
  VOID: 'Voided',
};

/** Gift vouchers sold: balance check by code, and the list with balances. */
export function GiftVouchersPanel() {
  const ctx = useFormatContext();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<GiftVoucherStatus | ''>('');
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(search.trim());
  const vouchers = useGiftVouchers({
    page,
    search: deferred || undefined,
    status: status || undefined,
  });
  const meta = vouchers.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gift vouchers"
        description="Sold at the point of sale; usable once paid, up to their balance."
      />
      <SalesNav />
      <BalanceCheck />

      <div className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_12rem]">
        <div className="relative">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search vouchers"
            placeholder="Code, client or recipient"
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
            setStatus(e.target.value as GiftVoucherStatus | '');
            setPage(1);
          }}
        >
          <option value="">Any status</option>
          {GIFT_VOUCHER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
      </div>

      {vouchers.isError ? (
        <QueryError error={vouchers.error} onRetry={() => void vouchers.refetch()} />
      ) : !vouchers.data ? (
        <Skeleton className="h-64 w-full" />
      ) : vouchers.data.items.length === 0 ? (
        <EmptyState
          icon={Gift}
          title={deferred || status ? 'No matching vouchers' : 'No gift vouchers yet'}
          description="Sell one from the point of sale (Other → Gift voucher)."
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>For</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Expires</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vouchers.data.items.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono whitespace-nowrap">
                      {formatVoucherCode(v.code)}
                      {v.soldInvoice && (
                        <Link
                          href={`/sales/invoices/${v.soldInvoice.id}`}
                          className="block font-sans text-xs text-muted-foreground hover:underline"
                        >
                          {v.soldInvoice.number}
                        </Link>
                      )}
                    </TableCell>
                    <TableCell>
                      {v.recipientName ?? v.customer?.fullName ?? (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <VoucherStatusBadge status={v.status} />
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {v.expiresOn ?? 'No expiry'}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {formatMoney(v.balance, ctx)}
                      <span className="block text-xs text-muted-foreground">
                        of {formatMoney(v.initialAmount, ctx)}
                      </span>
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

function BalanceCheck() {
  const ctx = useFormatContext();
  const [code, setCode] = useState('');
  const lookup = useVoucherLookup(code);
  const notFound = lookup.error instanceof ApiError && lookup.error.status === 404;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Check a balance</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input
          aria-label="Voucher code"
          className="font-mono sm:w-72"
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="ABCD EFGH JKMN"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        {lookup.isFetching && <Skeleton className="h-16 w-full" />}
        {notFound && <p className="text-sm text-muted-foreground">No voucher with this code.</p>}
        {lookup.isError && !notFound && <QueryError error={lookup.error} />}
        {lookup.data && (
          <div className="space-y-2 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold">{formatVoucherCode(lookup.data.code)}</span>
              <VoucherStatusBadge status={lookup.data.status} />
              <span className="font-semibold tabular-nums">
                {formatMoney(lookup.data.balance, ctx)}
              </span>
              <span className="text-muted-foreground">
                left of {formatMoney(lookup.data.initialAmount, ctx)}
                {lookup.data.expiresOn && ` · expires ${lookup.data.expiresOn}`}
              </span>
            </p>
            <ul className="divide-y rounded-lg border">
              {lookup.data.transactions.map((t) => (
                <li key={t.id} className="flex justify-between gap-2 px-3 py-2">
                  <span>
                    {TRANSACTION_LABEL[t.type]}
                    {t.invoice && ` · ${t.invoice.number}`}
                    <span className="block text-xs text-muted-foreground">
                      {formatDateTime(t.createdAt, ctx)}
                    </span>
                  </span>
                  <span className="tabular-nums">{formatMoney(t.balanceAfter, ctx)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
