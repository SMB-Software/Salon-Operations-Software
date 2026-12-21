'use client';

import { STOCK_MOVEMENT_TYPES, type StockMovementType } from '@salon/shared';
import { History, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { useFormatContext } from '@/lib/session';
import { useStockMovements } from '../api/use-inventory';
import { BranchSelect, formatDay, MOVEMENT_LABELS, quantity } from './inventory-bits';
import { InventoryNav } from './inventory-nav';

/** The stock ledger: every change of stock, newest first. It cannot be edited. */
export function MovementsPanel() {
  const ctx = useFormatContext();
  const [branchId, setBranchId] = useState<string | null>(null);
  const [type, setType] = useState<StockMovementType | ''>('');
  const movements = useStockMovements({
    branchId: branchId ?? undefined,
    type: type || undefined,
  });
  const rows = movements.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Every change of stock, with the document that made it."
      />
      <InventoryNav />

      <div className="flex flex-col gap-3 sm:flex-row">
        <BranchSelect allowAll className="sm:w-56" value={branchId} onChange={setBranchId} />
        <NativeSelect
          aria-label="Type"
          className="sm:w-56"
          value={type}
          onChange={(e) => setType(e.target.value as StockMovementType | '')}
        >
          <option value="">All movements</option>
          {STOCK_MOVEMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {MOVEMENT_LABELS[t]}
            </option>
          ))}
        </NativeSelect>
      </div>

      {movements.isError ? (
        <QueryError error={movements.error} onRetry={() => void movements.refetch()} />
      ) : !movements.data ? (
        <Skeleton className="h-64 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={History}
          title="No stock movements"
          description="Receipts, sales, adjustments and transfers appear here."
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Balance</TableHead>
                  <TableHead className="hidden md:table-cell">Document</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <span className="font-medium">{m.product.name}</span>
                      <Badge variant="muted" className="ml-2">
                        {MOVEMENT_LABELS[m.type]}
                      </Badge>
                      <span className="block text-xs text-muted-foreground">
                        {formatDay(m.businessDate, ctx.locale)} · {m.branch.name}
                        {m.batch ? ` · batch ${m.batch.batchNumber}` : ''}
                        {m.actorName ? ` · ${m.actorName}` : ''}
                      </span>
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${m.quantity.startsWith('-') ? 'text-destructive' : 'text-success'}`}
                    >
                      {m.quantity.startsWith('-') ? '' : '+'}
                      {quantity(m.quantity, m.product.unit)}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {m.balanceAfter}
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">
                      {m.document?.number ?? '—'}
                      {(m.note || m.reason) && (
                        <span className="block text-xs text-muted-foreground">
                          {[m.reason?.toLowerCase().replaceAll('_', ' '), m.note]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {movements.hasNextPage && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                disabled={movements.isFetchingNextPage}
                onClick={() => void movements.fetchNextPage()}
              >
                {movements.isFetchingNextPage && <Loader2 className="animate-spin" aria-hidden />}
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
