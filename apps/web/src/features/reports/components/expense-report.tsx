'use client';

import { EXPENSE_PAYMENT_METHOD_LABELS } from '@salon/shared';
import { Receipt } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { BarList } from '@/components/charts/bar-list';
import { ColumnChart } from '@/components/charts/column-chart';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import { useExpenseReport } from '../api/use-reports';
import { headline, money, Panel, periodLabel } from './report-bits';
import {
  ExportButtons,
  PeriodPicker,
  ReportPage,
  useReportBranch,
  usePeriod,
} from './report-shell';

/** Running costs over a period: by category, branch, payment method and over time. */
export function ExpenseReportView() {
  const ctx = useFormatContext();
  const fmt = money(ctx);
  const big = headline(ctx);
  const canOpen = usePermission('expenses.view');
  const { branchId, branchLabel } = useReportBranch();
  const period = usePeriod();
  const params = { branchId, from: period.from, to: period.to };
  const report = useExpenseReport(params, period.ready);
  const data = report.data;

  return (
    <ReportPage
      title="Expenses"
      description={`${branchLabel} · running costs by category`}
      actions={<ExportButtons name="expenses" params={params} disabled={!period.ready} />}
    >
      <PeriodPicker period={period} />
      {report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        period.ready && <Skeleton className="h-96 w-full" />
      ) : data.count === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No expenses in this period"
          description="Rent, bills and other running costs appear here once recorded."
          action={
            canOpen ? (
              <Button asChild variant="outline">
                <Link href="/expenses">Record expenses</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <StatCard label="Total expenses" value={big(data.total)} icon={Receipt} />
            <StatCard
              label="Expenses recorded"
              value={String(data.count)}
              icon={Receipt}
              hint="Voided ones left out"
            />
          </div>
          {data.trend.length > 1 && (
            <Panel title="Over time" description={data.interval === 'day' ? 'By day' : 'By month'}>
              <ColumnChart
                label="Expenses by period"
                locale={ctx.locale}
                points={data.trend.map((p) => ({
                  label: periodLabel(p.period, data.interval, ctx),
                  title: periodLabel(p.period, data.interval, ctx, true),
                  value: Number(p.amount),
                  display: fmt(p.amount),
                }))}
              />
            </Panel>
          )}
          <div className="grid gap-6 xl:grid-cols-3">
            <Panel title="Categories">
              <BarList
                items={data.categories.map((c) => ({
                  key: c.categoryId,
                  label: c.name,
                  detail: `${c.count}`,
                  value: Number(c.amount),
                  display: fmt(c.amount),
                }))}
              />
            </Panel>
            <Panel title="Branches">
              <BarList
                items={data.branches.map((b) => ({
                  key: b.branchId,
                  label: b.name,
                  detail: `${b.count}`,
                  value: Number(b.amount),
                  display: fmt(b.amount),
                }))}
              />
            </Panel>
            <Panel title="Paid by">
              <BarList
                items={data.paymentMethods.map((m) => ({
                  key: m.paymentMethod,
                  label: EXPENSE_PAYMENT_METHOD_LABELS[m.paymentMethod],
                  detail: `${m.count}`,
                  value: Number(m.amount),
                  display: fmt(m.amount),
                }))}
              />
            </Panel>
          </div>
        </>
      )}
    </ReportPage>
  );
}
