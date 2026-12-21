'use client';

import { sumMoney } from '@salon/shared';
import { HandCoins, Users } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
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
import { useFormatContext } from '@/lib/session';
import { useStaffCosts } from '../api/use-reports';
import { headline, money, Panel } from './report-bits';
import {
  ExportButtons,
  PeriodPicker,
  ReportPage,
  useReportBranch,
  usePeriod,
} from './report-shell';

const COLUMNS = [
  { key: 'commissions', label: 'Commissions' },
  { key: 'adjustments', label: 'Adjustments', wide: true },
  { key: 'salaries', label: 'Salaries' },
  { key: 'employerContributions', label: 'EPF/ETF', wide: true },
  { key: 'tips', label: 'Tips', wide: true },
  { key: 'totalCost', label: 'Total cost' },
] as const;

/** What each person cost in a period: commissions as earned, payroll once approved. */
export function StaffCostsView() {
  const ctx = useFormatContext();
  const fmt = money(ctx);
  const big = headline(ctx);
  const { branchId, branchLabel } = useReportBranch();
  const period = usePeriod();
  const params = { branchId, from: period.from, to: period.to };
  const report = useStaffCosts(params, period.ready);
  const data = report.data;
  const hide = (wide?: boolean) => (wide ? 'hidden lg:table-cell' : '');

  return (
    <ReportPage
      title="Staff costs"
      description={`${branchLabel} · commissions and payroll`}
      actions={<ExportButtons name="staff-costs" params={params} disabled={!period.ready} />}
    >
      <PeriodPicker period={period} />
      {report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        period.ready && <Skeleton className="h-96 w-full" />
      ) : data.rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No staff costs in this period"
          description="Commissions appear as sales are paid; salaries once a payroll run is approved."
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Total staff cost"
              value={big(data.totals.totalCost)}
              icon={HandCoins}
            />
            <StatCard
              label="Commissions"
              value={big(sumOf(data.totals.commissions, data.totals.adjustments))}
              icon={HandCoins}
              hint="Including adjustments"
            />
            <StatCard
              label="Salaries and contributions"
              value={big(sumOf(data.totals.salaries, data.totals.employerContributions))}
              icon={HandCoins}
              hint={`${data.payrollRuns.length} payroll run${data.payrollRuns.length === 1 ? '' : 's'}`}
            />
          </div>
          <Panel title="By person" description="Tips are passed on, so they are not a cost" flush>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  {COLUMNS.map((c) => (
                    <TableHead key={c.key} className={`text-right ${hide('wide' in c)}`}>
                      {c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((r) => (
                  <TableRow key={r.employeeId}>
                    <TableCell>{r.name}</TableCell>
                    {COLUMNS.map((c) => (
                      <TableCell
                        key={c.key}
                        className={`text-right tabular-nums ${hide('wide' in c)}`}
                      >
                        {fmt(r[c.key])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  {COLUMNS.map((c) => (
                    <TableCell
                      key={c.key}
                      className={`text-right font-semibold tabular-nums ${hide('wide' in c)}`}
                    >
                      {fmt(data.totals[c.key])}
                    </TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            </Table>
          </Panel>
          {data.payrollRuns.length > 0 && (
            <Panel title="Payroll runs" description="Counted by the date each run ends">
              <ul className="space-y-2 text-sm">
                {data.payrollRuns.map((run) => (
                  <li key={run.id} className="flex items-center justify-between gap-3">
                    <Link href={`/payroll/runs/${run.id}`} className="font-medium hover:underline">
                      {run.name}
                    </Link>
                    <span className="flex items-center gap-2 text-muted-foreground">
                      {run.startDate} – {run.endDate}
                      <Badge variant={run.status === 'DRAFT' ? 'warning' : 'muted'}>
                        {run.status === 'DRAFT' ? 'Draft, not counted' : run.status.toLowerCase()}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </ReportPage>
  );
}

const sumOf = (a: string, b: string) => sumMoney([a, b]);
