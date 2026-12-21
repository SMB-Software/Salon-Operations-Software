'use client';

import { addDays, localDate, type SalesFigures } from '@salon/shared';
import { BarChart3, Banknote, ReceiptText, Undo2, Wallet } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { useDailySales } from '@/features/sales/api/use-sales';
import { formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { useSessionStore } from '@/stores/session-store';
import { ExportButtons, ReportsNav } from './report-shell';

const MAX_DAYS = 31;

/**
 * Daily sales (Phase 3): by business date, for the branch picked in the
 * header (or every branch the user can see). Invoice figures leave voided
 * invoices out; "collected" is money in minus money paid back, any method.
 */
export function DailySalesReport() {
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const branchId = useSessionStore((s) => s.branchId);
  const branchName = useSessionStore(
    (s) => s.me?.branches.find((b) => b.id === s.branchId)?.name ?? null,
  );
  const today = localDate(new Date(), ctx.timeZone);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const invalid = !from || !to || to < from;
  const tooLong = !invalid && addDays(from, MAX_DAYS - 1) < to;
  const report = useDailySales(
    { branchId: branchId ?? undefined, from, to },
    { enabled: !invalid && !tooLong },
  );
  const data = report.data;
  const quiet = data && data.totals.invoiceCount === 0 && data.totals.collected === '0.00';

  const preset = (days: number) => {
    setTo(today);
    setFrom(addDays(today, -(days - 1)));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily sales"
        description={`${branchName ?? 'All branches'} · by business day`}
        actions={
          <ExportButtons
            name="daily-sales"
            params={{ branchId: branchId ?? undefined, from, to }}
            disabled={invalid || tooLong}
          />
        }
      />
      <ReportsNav />

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="report-from">From</Label>
          <Input
            id="report-from"
            type="date"
            value={from}
            max={today}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-to">To</Label>
          <Input
            id="report-to"
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => preset(1)}>
            Today
          </Button>
          <Button variant="outline" size="sm" onClick={() => preset(7)}>
            7 days
          </Button>
          <Button variant="outline" size="sm" onClick={() => preset(MAX_DAYS)}>
            {MAX_DAYS} days
          </Button>
        </div>
      </div>
      {invalid && <FormAlert>The end date is before the start date.</FormAlert>}
      {tooLong && <FormAlert>A report covers at most {MAX_DAYS} days.</FormAlert>}

      {report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        !invalid && !tooLong && <Skeleton className="h-96 w-full" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Net sales"
              value={fmt(data.totals.netSales)}
              icon={BarChart3}
              hint="Services and items, after discounts, before tax"
            />
            <StatCard
              label="Collected"
              value={fmt(data.totals.collected)}
              icon={Wallet}
              hint="Money in minus money paid back"
            />
            <StatCard
              label="Invoices"
              value={String(data.totals.invoiceCount)}
              icon={ReceiptText}
              hint={data.totals.voidCount ? `${data.totals.voidCount} voided` : undefined}
            />
            <StatCard
              label="Refunds"
              value={fmt(data.totals.refunds)}
              icon={Undo2}
              hint="Credit notes issued"
            />
          </div>

          {quiet ? (
            <EmptyState
              icon={Banknote}
              title="No sales in this period"
              description="Sales appear here as soon as they are charged at the point of sale."
            />
          ) : (
            <>
              <Card className="py-0">
                <CardHeader className="pt-6">
                  <CardTitle className="text-lg">By day</CardTitle>
                </CardHeader>
                <CardContent className="px-0">
                  <FiguresTable rows={data.days} totals={data.totals} />
                </CardContent>
              </Card>

              <div className="grid gap-6 xl:grid-cols-3">
                <Card className="py-0">
                  <CardHeader className="pt-6">
                    <CardTitle className="text-lg">Payment methods</CardTitle>
                  </CardHeader>
                  <CardContent className="px-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Method</TableHead>
                          <TableHead className="text-right">In</TableHead>
                          <TableHead className="text-right">Out</TableHead>
                          <TableHead className="text-right">Net</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.paymentMix.map((m) => (
                          <TableRow key={`${m.methodName}-${m.methodType}`}>
                            <TableCell>{m.methodName}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {fmt(m.received)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {fmt(m.refunded)}
                            </TableCell>
                            <TableCell className="text-right font-medium tabular-nums">
                              {fmt(m.net)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                <Card className="py-0">
                  <CardHeader className="pt-6">
                    <CardTitle className="text-lg">Services and items</CardTitle>
                  </CardHeader>
                  <CardContent className="px-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Item</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="text-right">Net sales</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.services.map((s) => (
                          <TableRow key={`${s.serviceId ?? 'custom'}-${s.name}`}>
                            <TableCell>{s.name}</TableCell>
                            <TableCell className="text-right tabular-nums">{s.quantity}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {fmt(s.netSales)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                <Card className="py-0">
                  <CardHeader className="pt-6">
                    <CardTitle className="text-lg">Staff</CardTitle>
                  </CardHeader>
                  <CardContent className="px-0">
                    {data.staff.length === 0 ? (
                      <p className="px-6 pb-6 text-sm text-muted-foreground">
                        No sales were assigned to staff.
                      </p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Name</TableHead>
                            <TableHead className="text-right">Services</TableHead>
                            <TableHead className="text-right">Net sales</TableHead>
                            <TableHead className="text-right">Tips</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.staff.map((s) => (
                            <TableRow key={s.employeeId}>
                              <TableCell>{s.name}</TableCell>
                              <TableCell className="text-right tabular-nums">
                                {s.services}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {fmt(s.netSales)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {fmt(s.tips)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

const COLUMNS: { key: keyof SalesFigures; label: string; wide?: boolean }[] = [
  { key: 'invoiceCount', label: 'Invoices' },
  { key: 'grossSales', label: 'Gross', wide: true },
  { key: 'discounts', label: 'Discounts', wide: true },
  { key: 'netSales', label: 'Net sales' },
  { key: 'serviceCharge', label: 'Service charge', wide: true },
  { key: 'tax', label: 'Tax', wide: true },
  { key: 'giftVouchersSold', label: 'Vouchers sold', wide: true },
  { key: 'invoiced', label: 'Invoiced' },
  { key: 'refunds', label: 'Refunds', wide: true },
  { key: 'tips', label: 'Tips', wide: true },
  { key: 'collected', label: 'Collected' },
];

function FiguresTable({
  rows,
  totals,
}: {
  rows: (SalesFigures & { date: string })[];
  totals: SalesFigures;
}) {
  const ctx = useFormatContext();
  const cell = (figures: SalesFigures, key: keyof SalesFigures) => {
    const value = figures[key];
    return typeof value === 'number' ? String(value) : formatMoney(value, ctx);
  };
  const hide = (wide?: boolean) => (wide ? 'hidden lg:table-cell' : '');
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Day</TableHead>
          {COLUMNS.map((c) => (
            <TableHead key={c.key} className={`text-right ${hide(c.wide)}`}>
              {c.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.date}>
            <TableCell className="whitespace-nowrap">{row.date}</TableCell>
            {COLUMNS.map((c) => (
              <TableCell key={c.key} className={`text-right tabular-nums ${hide(c.wide)}`}>
                {cell(row, c.key)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
      {rows.length > 1 && (
        <TableFooter>
          <TableRow>
            <TableCell className="font-semibold">Total</TableCell>
            {COLUMNS.map((c) => (
              <TableCell
                key={c.key}
                className={`text-right font-semibold tabular-nums ${hide(c.wide)}`}
              >
                {cell(totals, c.key)}
              </TableCell>
            ))}
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );
}
