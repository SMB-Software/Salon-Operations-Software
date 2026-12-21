'use client';

import { BarChart3, Banknote, ReceiptText, Undo2, Wallet } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { BarList } from '@/components/charts/bar-list';
import { ColumnChart } from '@/components/charts/column-chart';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useFormatContext } from '@/lib/session';
import { useSalesReport } from '../api/use-reports';
import { headline, money, Panel, periodLabel } from './report-bits';
import {
  ExportButtons,
  PeriodPicker,
  ReportPage,
  useReportBranch,
  usePeriod,
} from './report-shell';

const TOP_ITEMS = 10;

/** Sales over a period: trend, branches, services and products, staff, payment methods. */
export function SalesReportView() {
  const ctx = useFormatContext();
  const fmt = money(ctx);
  const big = headline(ctx);
  const { branchId, branchLabel } = useReportBranch();
  const period = usePeriod();
  const params = { branchId, from: period.from, to: period.to };
  const report = useSalesReport(params, period.ready);
  const data = report.data;
  const quiet = data && data.totals.invoiceCount === 0 && data.totals.collected === '0.00';

  return (
    <ReportPage
      title="Sales"
      description={`${branchLabel} · by service, staff, branch and payment method`}
      actions={<ExportButtons name="sales" params={params} disabled={!period.ready} />}
    >
      <PeriodPicker period={period} />
      {report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        period.ready && <Skeleton className="h-96 w-full" />
      ) : quiet ? (
        <EmptyState
          icon={Banknote}
          title="No sales in this period"
          description="Sales appear here as soon as they are charged at the point of sale."
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Net sales"
              value={big(data.totals.netSales)}
              icon={BarChart3}
              hint="After discounts, before tax"
            />
            <StatCard
              label="Collected"
              value={big(data.totals.collected)}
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
              value={big(data.totals.refunds)}
              icon={Undo2}
              hint="Credit notes issued"
            />
          </div>

          <Panel title="Net sales" description={data.interval === 'day' ? 'By day' : 'By month'}>
            <ColumnChart
              label="Net sales by period"
              locale={ctx.locale}
              points={data.trend.map((p) => ({
                label: periodLabel(p.period, data.interval, ctx),
                title: periodLabel(p.period, data.interval, ctx, true),
                value: Number(p.netSales),
                display: fmt(p.netSales),
              }))}
            />
          </Panel>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Services and products" description={`Top ${TOP_ITEMS} by net sales`}>
              <BarList
                items={data.items.slice(0, TOP_ITEMS).map((i) => ({
                  key: `${i.type}-${i.itemId ?? i.name}`,
                  label: i.name,
                  detail: `× ${Number(i.quantity)}`,
                  value: Number(i.netSales),
                  display: fmt(i.netSales),
                }))}
              />
            </Panel>
            <Panel title="Payment methods" description="Money in minus money paid back">
              <BarList
                items={data.paymentMix.map((m) => ({
                  key: `${m.methodName}-${m.methodType}`,
                  label: m.methodName,
                  value: Number(m.net),
                  display: fmt(m.net),
                }))}
              />
            </Panel>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            {data.branches.length > 1 && (
              <Panel title="Branches" flush>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Branch</TableHead>
                      <TableHead className="text-right">Invoices</TableHead>
                      <TableHead className="text-right">Net sales</TableHead>
                      <TableHead className="text-right">Collected</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.branches.map((b) => (
                      <TableRow key={b.branchId}>
                        <TableCell>{b.name}</TableCell>
                        <TableCell className="text-right tabular-nums">{b.invoiceCount}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(b.netSales)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmt(b.collected)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Panel>
            )}
            <Panel title="Staff" flush>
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
                        <TableCell className="text-right tabular-nums">{s.services}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(s.netSales)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(s.tips)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
          </div>
        </>
      )}
    </ReportPage>
  );
}
