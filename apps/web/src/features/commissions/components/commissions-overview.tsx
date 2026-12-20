'use client';

import { localDate, monthRange } from '@salon/shared';
import { Coins, HandCoins, Percent, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { MonthPicker } from '@/components/shared/month-picker';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { useCommissionSummary } from '../api/use-commissions';
import { CommissionsNav } from './commissions-nav';

/**
 * Commission overview for managers: per person, the month's commissionable
 * sales, commission, tips and adjustments (net of refunds and voids).
 */
export function CommissionsOverview() {
  const ctx = useFormatContext();
  const thisMonth = localDate(new Date(), ctx.timeZone).slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const { start, end } = monthRange(month);
  const summary = useCommissionSummary({ from: start, to: end });
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const data = summary.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commissions"
        description="Earned when invoices are paid in full; refunds and voids take them back."
        actions={<MonthPicker value={month} onChange={setMonth} max={thisMonth} />}
      />
      <CommissionsNav />

      {summary.isError ? (
        <QueryError error={summary.error} onRetry={() => void summary.refetch()} />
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
            <StatCard
              label="Commissionable sales"
              value={fmt(data.totals.sales)}
              icon={Wallet}
              hint="Net of discounts and refunds"
            />
            <StatCard label="Commission" value={fmt(data.totals.commission)} icon={Percent} />
            <StatCard label="Tips" value={fmt(data.totals.tips)} icon={HandCoins} />
            <StatCard
              label="To pay"
              value={fmt(data.totals.total)}
              icon={Coins}
              hint="Including adjustments"
            />
          </div>

          {data.rows.length === 0 ? (
            <EmptyState
              icon={Percent}
              title="No commissions this month"
              description="Set up commission rules, then commissions appear as invoices are paid."
            />
          ) : (
            <Card className="py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Staff</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Sales</TableHead>
                    <TableHead className="text-right">Commission</TableHead>
                    <TableHead className="hidden text-right md:table-cell">Tips</TableHead>
                    <TableHead className="hidden text-right md:table-cell">Adjustments</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.map((row) => (
                    <TableRow key={row.employeeId}>
                      <TableCell>
                        <Link
                          href={`/commissions/staff/${row.employeeId}?month=${month}`}
                          className="font-medium hover:underline"
                        >
                          {row.employeeName}
                        </Link>
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">
                        {fmt(row.sales)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmt(row.commission)}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums md:table-cell">
                        {fmt(row.tips)}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums md:table-cell">
                        {fmt(row.adjustments)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {fmt(row.total)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell>Total</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {fmt(data.totals.sales)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fmt(data.totals.commission)}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {fmt(data.totals.tips)}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {fmt(data.totals.adjustments)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fmt(data.totals.total)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
