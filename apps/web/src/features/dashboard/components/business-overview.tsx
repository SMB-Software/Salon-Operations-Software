'use client';

import { changePercent, type DashboardSummary } from '@salon/shared';
import { AlertTriangle, Landmark, Package, TrendingDown, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { BarList } from '@/components/charts/bar-list';
import { ColumnChart } from '@/components/charts/column-chart';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatDateTime, formatMoney, type FormatContext } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * The business at a glance (Phase 7), from GET /dashboard: this month's sales
 * against the same days last month with a 30-day trend, month-to-date profit,
 * and stock. Each card shows only when the API filled its section, which it
 * does by permission.
 */
export function BusinessOverview({
  summary,
  ctx,
}: {
  summary: DashboardSummary;
  ctx: FormatContext;
}) {
  const { sales, finance, stock } = summary;
  if (!sales && !finance && !stock) return null;
  const fmt = (v: string) => formatMoney(v, ctx, { wholeUnits: true });
  const day = (date: string, options: Intl.DateTimeFormatOptions) =>
    formatDateTime(new Date(`${date}T12:00:00Z`), { locale: ctx.locale, timeZone: 'UTC' }, options);

  return (
    <section aria-label="Business overview" className="grid gap-6 lg:grid-cols-3">
      {sales && (
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Sales this month</CardTitle>
            <CardDescription>
              Net sales, last 30 days. Month to date{' '}
              <span className="font-medium text-foreground tabular-nums">
                {fmt(sales.monthToDate.netSales)}
              </span>
              <Change
                now={sales.monthToDate.netSales}
                before={sales.previousMonthToDate.netSales}
              />
            </CardDescription>
            <CardAction>
              <Button asChild variant="outline" size="sm">
                <Link href="/reports/sales">Sales report</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-6">
            <ColumnChart
              label="Net sales by day, last 30 days"
              locale={ctx.locale}
              height={160}
              points={sales.trend.map((p) => ({
                label: day(p.date, { day: 'numeric', month: 'short' }),
                title: day(p.date, { weekday: 'short', day: 'numeric', month: 'short' }),
                value: Number(p.netSales),
                display: formatMoney(p.netSales, ctx),
              }))}
            />
            <div className="grid gap-6 sm:grid-cols-2">
              <div className="space-y-3">
                <p className="text-sm font-medium">Top services and products</p>
                <BarList
                  empty="No sales this month yet."
                  items={sales.topItems.map((i) => ({
                    key: `${i.type}-${i.itemId ?? i.name}`,
                    label: i.name,
                    value: Number(i.netSales),
                    display: fmt(i.netSales),
                  }))}
                />
              </div>
              <div className="space-y-3">
                <p className="text-sm font-medium">Top staff</p>
                <BarList
                  empty="No sales assigned to staff this month."
                  items={sales.topStaff.map((s) => ({
                    key: s.employeeId,
                    label: s.name,
                    detail: `${s.services} services`,
                    value: Number(s.netSales),
                    display: fmt(s.netSales),
                  }))}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      )}
      <div className="space-y-6">
        {finance && (
          <Card>
            <CardHeader>
              <CardTitle>Profit this month</CardTitle>
              <CardDescription>To date, before payroll still in draft</CardDescription>
              <CardAction>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/reports/profit-and-loss">Details</Link>
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-3">
              <p
                className={cn(
                  'flex items-center gap-2 font-display text-3xl font-semibold tabular-nums',
                  finance.monthToDate.netProfit.startsWith('-') && 'text-destructive',
                )}
              >
                {finance.monthToDate.netProfit.startsWith('-') ? (
                  <TrendingDown className="size-6" aria-label="Loss" />
                ) : (
                  <Landmark className="size-6 text-muted-foreground" aria-hidden />
                )}
                {fmt(finance.monthToDate.netProfit)}
              </p>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Revenue</dt>
                <dd className="text-right tabular-nums">{fmt(finance.monthToDate.revenue)}</dd>
                <dt className="text-muted-foreground">Cost of sales</dt>
                <dd className="text-right tabular-nums">{fmt(finance.monthToDate.costOfSales)}</dd>
                <dt className="text-muted-foreground">Running costs</dt>
                <dd className="text-right tabular-nums">
                  {fmt(finance.monthToDate.operatingExpenses)}
                </dd>
              </dl>
              {finance.draftPayrollRuns > 0 && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <AlertTriangle className="size-3.5" aria-hidden />
                  {finance.draftPayrollRuns} payroll run
                  {finance.draftPayrollRuns === 1 ? '' : 's'} in draft, not counted
                </p>
              )}
            </CardContent>
          </Card>
        )}
        {stock && (
          <Card>
            <CardHeader>
              <CardTitle>Stock</CardTitle>
              <CardDescription>At latest cost prices</CardDescription>
              <CardAction>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/inventory">Inventory</Link>
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="flex items-center gap-2 font-display text-3xl font-semibold tabular-nums">
                <Package className="size-6 text-muted-foreground" aria-hidden />
                {fmt(stock.stockValue)}
              </p>
              <p className="text-sm text-muted-foreground">
                {stock.lowStockCount === 0 ? (
                  'Nothing is running low.'
                ) : (
                  <Link href="/inventory" className="font-medium text-foreground hover:underline">
                    {stock.lowStockCount} product{stock.lowStockCount === 1 ? '' : 's'} running low
                  </Link>
                )}
                {stock.uncostedProducts > 0 && ` · ${stock.uncostedProducts} without a cost price`}
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </section>
  );
}

/** "+12.5% on last month" (same days), or nothing when last month had no sales. */
function Change({ now, before }: { now: string; before: string }) {
  const pct = changePercent(now, before);
  if (pct === null) return null;
  const down = pct.startsWith('-');
  const Icon = down ? TrendingDown : TrendingUp;
  return (
    <span className="ml-2 inline-flex items-center gap-1 whitespace-nowrap">
      <Icon className="size-3.5" aria-hidden />
      {down ? '' : '+'}
      {pct}% on the same days last month
    </span>
  );
}
