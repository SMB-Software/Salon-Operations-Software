'use client';

import { percentOf, type ProfitAndLossFigures } from '@salon/shared';
import { Landmark, Percent, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { FormAlert } from '@/components/shared/form-alert';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { BarList } from '@/components/charts/bar-list';
import { ColumnChart } from '@/components/charts/column-chart';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { useFormatContext } from '@/lib/session';
import { cn } from '@/lib/utils';
import { useProfitAndLoss } from '../api/use-reports';
import { headline, money, Panel, periodLabel } from './report-bits';
import {
  ExportButtons,
  PeriodPicker,
  ReportPage,
  useReportBranch,
  usePeriod,
} from './report-shell';

/** The statement's lines; subtotals in bold, costs shown as deductions. */
const LINES: { key: keyof ProfitAndLossFigures; label: string; total?: boolean; less?: boolean }[] =
  [
    { key: 'netSales', label: 'Net sales' },
    { key: 'serviceCharge', label: 'Service charge' },
    { key: 'refunds', label: 'Refunds', less: true },
    { key: 'revenue', label: 'Revenue', total: true },
    { key: 'productCost', label: 'Cost of products sold', less: true },
    { key: 'consumablesCost', label: 'Products used in services', less: true },
    { key: 'commissions', label: 'Commissions', less: true },
    { key: 'grossProfit', label: 'Gross profit', total: true },
    { key: 'salaries', label: 'Salaries and wages', less: true },
    { key: 'employerContributions', label: 'Employer contributions (EPF/ETF)', less: true },
    { key: 'expenses', label: 'Expenses', less: true },
    { key: 'stockLosses', label: 'Stock written off', less: true },
    { key: 'netProfit', label: 'Net profit', total: true },
  ];

/**
 * Profit and loss for a period: revenue from sales, the cost of what was
 * sold and of the people who sold it, then running costs. Read live from the
 * ledgers (ADR-020); payroll counts once a run is approved.
 */
export function ProfitAndLossView() {
  const ctx = useFormatContext();
  const fmt = money(ctx);
  const big = headline(ctx);
  const { branchId, branchLabel } = useReportBranch();
  const period = usePeriod();
  const params = { branchId, from: period.from, to: period.to };
  const report = useProfitAndLoss(params, period.ready);
  const data = report.data;
  const margin = data ? percentOf(data.total.netProfit, data.total.revenue) : null;

  return (
    <ReportPage
      title="Profit & loss"
      description={`${branchLabel} · revenue, costs and profit`}
      actions={<ExportButtons name="profit-and-loss" params={params} disabled={!period.ready} />}
    >
      <PeriodPicker period={period} />
      {report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        period.ready && <Skeleton className="h-96 w-full" />
      ) : (
        <>
          {data.draftPayrollRuns > 0 && (
            <FormAlert tone="info">
              {data.draftPayrollRuns} payroll run{data.draftPayrollRuns === 1 ? ' is' : 's are'}{' '}
              still a draft and not counted yet. Approve payroll to include salaries.
            </FormAlert>
          )}
          {data.uncostedMovements > 0 && (
            <FormAlert tone="info">
              {data.uncostedMovements} stock movement{data.uncostedMovements === 1 ? '' : 's'} had
              no cost price, so product costs may be understated.
            </FormAlert>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Revenue" value={big(data.total.revenue)} icon={Wallet} />
            <StatCard
              label="Gross profit"
              value={big(data.total.grossProfit)}
              icon={TrendingUp}
              hint="Revenue less products and commissions"
            />
            <StatCard
              label="Net profit"
              value={big(data.total.netProfit)}
              icon={data.total.netProfit.startsWith('-') ? TrendingDown : Landmark}
              hint="After salaries, expenses and stock losses"
            />
            <StatCard
              label="Net margin"
              value={margin === null ? null : `${margin}%`}
              icon={Percent}
              hint={margin === null ? 'No revenue in this period' : 'Net profit ÷ revenue'}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-5">
            <Panel title="Statement" flush className="xl:col-span-3">
              <Table>
                <TableBody>
                  {LINES.map((line) => {
                    const value = data.total[line.key];
                    return (
                      <TableRow key={line.key} className={cn(line.total && 'bg-muted/40')}>
                        <TableCell className={cn(line.total ? 'font-semibold' : 'pl-8')}>
                          {line.label}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'text-right tabular-nums',
                            line.total && 'font-semibold',
                            value.startsWith('-') && 'text-destructive',
                          )}
                        >
                          {line.less && value !== '0.00' ? `(${fmt(value)})` : fmt(value)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Panel>
            <div className="space-y-6 xl:col-span-2">
              <Panel title="Expenses by category">
                <BarList
                  empty="No expenses recorded in this period."
                  items={data.expensesByCategory.map((c) => ({
                    key: c.categoryId,
                    label: c.name,
                    detail: `${c.count}`,
                    value: Number(c.amount),
                    display: fmt(c.amount),
                  }))}
                />
              </Panel>
              <Panel title="Not in profit" description="Collected for others or owed to clients">
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Tax collected</dt>
                  <dd className="text-right tabular-nums">{fmt(data.memo.taxCollected)}</dd>
                  <dt className="text-muted-foreground">Tips for staff</dt>
                  <dd className="text-right tabular-nums">{fmt(data.memo.tipsCollected)}</dd>
                  <dt className="text-muted-foreground">Gift vouchers sold</dt>
                  <dd className="text-right tabular-nums">{fmt(data.memo.giftVouchersSold)}</dd>
                  <dt className="text-muted-foreground">Money collected</dt>
                  <dd className="text-right tabular-nums">{fmt(data.memo.collected)}</dd>
                </dl>
              </Panel>
            </div>
          </div>

          {data.periods.length > 1 && (
            <Panel title="Net profit" description={data.interval === 'day' ? 'By day' : 'By month'}>
              <ColumnChart
                label="Net profit by period"
                locale={ctx.locale}
                points={data.periods.map((p) => ({
                  label: periodLabel(p.period, data.interval, ctx),
                  title: periodLabel(p.period, data.interval, ctx, true),
                  value: Number(p.netProfit),
                  display: fmt(p.netProfit),
                }))}
              />
            </Panel>
          )}
        </>
      )}
    </ReportPage>
  );
}
