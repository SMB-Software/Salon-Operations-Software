'use client';

import { ReceiptText } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { useInvoices } from '../api/use-sales';
import { InvoiceStatusBadge } from './sales-badges';

/** A client's invoices, newest first (client profile; needs sales.view). */
export function CustomerInvoices({ customerId }: { customerId: string }) {
  const ctx = useFormatContext();
  const invoices = useInvoices({ customerId, pageSize: 50 });

  if (invoices.isError) {
    return <QueryError error={invoices.error} onRetry={() => void invoices.refetch()} />;
  }
  if (!invoices.data) return <Skeleton className="h-40 w-full" />;
  if (invoices.data.items.length === 0) {
    return <EmptyState icon={ReceiptText} title="No invoices yet" />;
  }
  return (
    <Card className="divide-y py-0">
      {invoices.data.items.map((invoice) => (
        <Link
          key={invoice.id}
          href={`/sales/invoices/${invoice.id}`}
          className="flex flex-col gap-1 px-4 py-3 hover:bg-muted/40 sm:flex-row sm:items-center"
        >
          <div className="min-w-0 flex-1">
            <p className="font-medium">{invoice.number}</p>
            <p className="text-sm text-muted-foreground">{formatDateTime(invoice.issuedAt, ctx)}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm tabular-nums">{formatMoney(invoice.total, ctx)}</span>
            <InvoiceStatusBadge status={invoice.status} />
          </div>
        </Link>
      ))}
    </Card>
  );
}
