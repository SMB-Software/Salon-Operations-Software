'use client';

import { localDate } from '@salon/shared';
import { Package, PackageX } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { QueryError } from '@/components/shared/query-error';
import { StatCard } from '@/components/shared/stat-card';
import { BarList } from '@/components/charts/bar-list';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { useStockValuation } from '../api/use-reports';
import { headline, money, Panel } from './report-bits';
import { ExportButtons, ReportPage, useReportBranch } from './report-shell';

/** What the stock on hand was worth at the end of a day, at each product's latest cost. */
export function StockValuationView() {
  const ctx = useFormatContext();
  const fmt = money(ctx);
  const big = headline(ctx);
  const today = localDate(new Date(), ctx.timeZone);
  const [asOf, setAsOf] = useState(today);
  const { branchId, branchLabel } = useReportBranch();
  const params = { branchId, asOf: asOf || today };
  const report = useStockValuation(params);
  const data = report.data;
  const held = data?.rows.filter((r) => Number(r.quantity) !== 0) ?? [];

  return (
    <ReportPage
      title="Stock value"
      description={`${branchLabel} · quantity on hand × latest cost`}
      actions={<ExportButtons name="stock-valuation" params={params} />}
    >
      <div className="space-y-1.5">
        <Label htmlFor="stock-as-of">At the end of</Label>
        <Input
          id="stock-as-of"
          type="date"
          className="w-auto"
          value={asOf}
          max={today}
          onChange={(e) => setAsOf(e.target.value)}
        />
      </div>
      {report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        <Skeleton className="h-96 w-full" />
      ) : held.length === 0 ? (
        <EmptyState
          icon={PackageX}
          title="No stock on hand"
          description="Stock appears here once goods are received."
        />
      ) : (
        <>
          {data.uncostedProducts > 0 && (
            <FormAlert tone="info">
              {data.uncostedProducts} product{data.uncostedProducts === 1 ? ' has' : 's have'} no
              cost price yet and count as nothing. Set a cost price or receive them with a cost.
            </FormAlert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <StatCard label="Stock value" value={big(data.totalValue)} icon={Package} />
            <StatCard label="Products in stock" value={String(held.length)} icon={Package} />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Categories">
              <BarList
                items={data.categories.map((c) => ({
                  key: c.name ?? 'none',
                  label: c.name ?? 'No category',
                  value: Number(c.value),
                  display: fmt(c.value),
                }))}
              />
            </Panel>
            {data.branches.length > 1 && (
              <Panel title="Branches">
                <BarList
                  items={data.branches.map((b) => ({
                    key: b.branchId,
                    label: b.name,
                    value: Number(b.value),
                    display: fmt(b.value),
                  }))}
                />
              </Panel>
            )}
          </div>
          <Panel title="Products" flush>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="hidden md:table-cell">Category</TableHead>
                  <TableHead className="text-right">On hand</TableHead>
                  <TableHead className="text-right">Unit cost</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {held.map((r) => (
                  <TableRow key={r.productId}>
                    <TableCell>
                      <span className="font-medium">{r.name}</span>
                      {r.sku && (
                        <span className="block text-xs text-muted-foreground">{r.sku}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {r.category ?? '—'}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {Number(r.quantity)} {r.unit}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.unitCost === null ? '—' : fmt(r.unitCost)}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {fmt(r.value)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        </>
      )}
    </ReportPage>
  );
}
