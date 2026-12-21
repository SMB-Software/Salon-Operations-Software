'use client';

import {
  isNonNegativeQuantity,
  STOCK_ADJUSTMENT_REASON_LABELS,
  STOCK_ADJUSTMENT_REASONS,
  type StockAdjustmentReason,
  type StockLevel,
} from '@salon/shared';
import { Boxes, Loader2, Plus, SlidersHorizontal, Trash2, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { Textarea } from '@/components/ui/textarea';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission, useSessionPermissions } from '@/stores/session-store';
import {
  newIdempotencyKey,
  useBatches,
  useCreateAdjustment,
  useLowStock,
  useSetReorderLevel,
  useStockLevels,
} from '../api/use-inventory';
import {
  BranchSelect,
  Pager,
  quantity,
  useInventoryBranches,
  useProductOptions,
  validChange,
} from './inventory-bits';
import { InventoryNav, useFirstInventorySection } from './inventory-nav';

/** /inventory: stock levels, or the first section of the area this role may open. */
export function InventoryHome() {
  const canView = usePermission('inventory.view');
  const permissions = useSessionPermissions();
  const first = useFirstInventorySection();
  const router = useRouter();

  useEffect(() => {
    if (!canView && first) router.replace(first);
  }, [canView, first, router]);

  if (canView) return <StockPanel />;
  if (!permissions || first) return <Skeleton className="h-64 w-full" />;
  return (
    <EmptyState
      icon={Boxes}
      title="Not available to you"
      description="Your role doesn't include inventory."
    />
  );
}

/**
 * What a branch holds of each product, with low-stock alerts. Stock changes
 * only through documents: receipts, sales, adjustments and transfers.
 */
function StockPanel() {
  const ctx = useFormatContext();
  const canAdjust = usePermission('inventory.adjust');
  const canSetLevels = usePermission('inventory.manage') || canAdjust;
  const { defaultId } = useInventoryBranches();
  const [chosenBranch, setBranchId] = useState<string | null>(null);
  const branchId = chosenBranch ?? defaultId;
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [adjusting, setAdjusting] = useState(false);
  const [levelFor, setLevelFor] = useState<StockLevel | null>(null);
  const deferred = useDeferredValue(search.trim());

  const stock = useStockLevels(
    branchId
      ? { branchId, page, pageSize: 25, search: deferred || undefined, low: lowOnly || undefined }
      : null,
  );
  const low = useLowStock(null);
  const lowElsewhere = (low.data ?? []).filter((l) => l.branch.id !== branchId);

  const adjustButton = canAdjust && branchId && (
    <Button onClick={() => setAdjusting(true)}>
      <SlidersHorizontal aria-hidden />
      Adjust stock
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Stock at each branch, received, sold, used, adjusted and transferred."
        actions={adjustButton}
      />
      <InventoryNav />

      {low.data && low.data.length > 0 && (
        <Card className="border-warning/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-warning" aria-hidden />
              {low.data.length === 1 ? '1 product is low' : `${low.data.length} products are low`}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {low.data
              .slice(0, 6)
              .map(
                (l) =>
                  `${l.product.name} (${l.branch.name}: ${quantity(l.quantity, l.product.unit)})`,
              )
              .join(' · ')}
            {low.data.length > 6 && ' …'}
            {lowElsewhere.length > 0 && lowElsewhere.length === low.data.length && (
              <span className="block">All at other branches.</span>
            )}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <BranchSelect
          className="sm:w-56"
          value={branchId}
          onChange={(id) => {
            setBranchId(id);
            setPage(1);
          }}
        />
        <Input
          type="search"
          placeholder="Search by name, code or barcode"
          aria-label="Search products"
          className="sm:max-w-xs"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id="low-only"
            checked={lowOnly}
            onCheckedChange={(checked) => {
              setLowOnly(checked === true);
              setPage(1);
            }}
          />
          <Label htmlFor="low-only">Low stock only</Label>
        </div>
      </div>

      {!branchId ? (
        <EmptyState icon={Boxes} title="No branch" description="You don't work at any branch." />
      ) : stock.isError ? (
        <QueryError error={stock.error} onRetry={() => void stock.refetch()} />
      ) : !stock.data ? (
        <Skeleton className="h-64 w-full" />
      ) : stock.data.items.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title={deferred || lowOnly ? 'Nothing matches' : 'No products yet'}
          description={
            deferred || lowOnly
              ? 'Try another search, or show every product.'
              : 'Add products under Products, then receive stock under Purchasing.'
          }
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">On hand</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Reorder at</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Value</TableHead>
                  {canSetLevels && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {stock.data.items.map((level) => (
                  <TableRow key={level.product.id}>
                    <TableCell>
                      <span className="font-medium">{level.product.name}</span>
                      {level.low && (
                        <Badge variant="warning" className="ml-2">
                          Low
                        </Badge>
                      )}
                      {!level.product.isActive && (
                        <Badge variant="muted" className="ml-2">
                          Retired
                        </Badge>
                      )}
                      <span className="block text-xs text-muted-foreground">
                        {[level.product.sku, level.product.categoryName]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${Number(level.quantity) < 0 ? 'text-destructive' : ''}`}
                    >
                      {quantity(level.quantity, level.product.unit)}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {level.reorderLevel ?? '—'}
                      {level.branchReorderLevel !== null && (
                        <span className="block text-xs text-muted-foreground">this branch</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {formatMoney(level.value, ctx)}
                    </TableCell>
                    {canSetLevels && (
                      <TableCell>
                        <Button variant="ghost" size="sm" onClick={() => setLevelFor(level)}>
                          Reorder level
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pager meta={stock.data.meta} page={page} onPage={setPage} />
        </>
      )}

      {adjusting && branchId && (
        <AdjustDialog branchId={branchId} onClose={() => setAdjusting(false)} />
      )}
      {levelFor && <ReorderLevelDialog level={levelFor} onClose={() => setLevelFor(null)} />}
    </div>
  );
}

function ReorderLevelDialog({ level, onClose }: { level: StockLevel; onClose: () => void }) {
  const save = useSetReorderLevel();
  const [value, setValue] = useState(level.branchReorderLevel ?? '');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = value.trim() === '' || isNonNegativeQuantity(value.trim());

  const submit = () =>
    save.mutate(
      {
        branchId: level.branch.id,
        productId: level.product.id,
        reorderLevel: value.trim() === '' ? null : value.trim(),
      },
      {
        onSuccess: () => {
          toast.success('Reorder level saved');
          onClose();
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Reorder level</DialogTitle>
          <DialogDescription>
            {level.product.name} at {level.branch.name}. It shows as low at or below this level.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <FormField
            id="reorder-level"
            label={`This branch's level (${level.product.unit})`}
            hint="Empty: use the product's level for every branch."
          >
            <Input
              autoFocus
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface AdjustRow {
  productId: string;
  batchId: string;
  value: string;
}

/** Counts, damage, expiry... one reason for the whole adjustment. */
function AdjustDialog({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const products = useProductOptions();
  const create = useCreateAdjustment();
  const [key] = useState(newIdempotencyKey);
  const [reason, setReason] = useState<StockAdjustmentReason>('COUNT');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<AdjustRow[]>([{ productId: '', batchId: '', value: '' }]);
  const [failure, setFailure] = useState<string | null>(null);
  const counting = reason === 'COUNT';

  const ids = rows.map((r) => `${r.productId}:${r.batchId}`);
  const duplicate = ids.some((id, i) => ids.indexOf(id) !== i);
  const valid =
    rows.length > 0 &&
    !duplicate &&
    rows.every(
      (r) =>
        r.productId && (counting ? isNonNegativeQuantity(r.value.trim()) : validChange(r.value)),
    );

  const setRow = (index: number, patch: Partial<AdjustRow>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const submit = () =>
    create.mutate(
      {
        key,
        branchId,
        reason,
        note: note.trim() || null,
        lines: rows.map((r) => ({
          productId: r.productId,
          ...(r.batchId ? { batchId: r.batchId } : {}),
          ...(counting ? { countedQuantity: r.value.trim() } : { quantity: r.value.trim() }),
        })),
      },
      {
        onSuccess: (adjustment) => {
          toast.success(`Stock adjusted (${adjustment.number})`);
          onClose();
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Adjust stock</DialogTitle>
          <DialogDescription>
            Recorded with its reason and your name; it cannot be edited afterwards.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <FormField id="adjust-reason" label="Reason">
            <NativeSelect
              value={reason}
              onChange={(e) => setReason(e.target.value as StockAdjustmentReason)}
            >
              {STOCK_ADJUSTMENT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {STOCK_ADJUSTMENT_REASON_LABELS[r]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              {counting ? 'What is on the shelf' : 'Change (e.g. -2 written off, 5 found)'}
            </legend>
            {products.isError && <FormAlert>{errorMessage(products.error)}</FormAlert>}
            {rows.map((row, i) => (
              <AdjustLine
                key={i}
                index={i}
                row={row}
                branchId={branchId}
                counting={counting}
                products={products.data?.items ?? []}
                onChange={(patch) => setRow(i, patch)}
                onRemove={rows.length > 1 ? () => setRows(rows.filter((_, j) => j !== i)) : null}
              />
            ))}
            {duplicate && (
              <p className="text-sm text-destructive">List each product (and batch) once.</p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRows([...rows, { productId: '', batchId: '', value: '' }])}
            >
              <Plus aria-hidden />
              Add a product
            </Button>
          </fieldset>
          <FormField id="adjust-note" label="Note (optional)">
            <Textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save adjustment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AdjustLine({
  index,
  row,
  branchId,
  counting,
  products,
  onChange,
  onRemove,
}: {
  index: number;
  row: AdjustRow;
  branchId: string;
  counting: boolean;
  products: { id: string; name: string; unit: string; trackBatches: boolean }[];
  onChange: (patch: Partial<AdjustRow>) => void;
  onRemove: (() => void) | null;
}) {
  const product = products.find((p) => p.id === row.productId);
  const batches = useBatches(product?.trackBatches ? branchId : null, product?.id ?? null);
  return (
    <div className="grid grid-cols-[1fr_6rem_auto] items-end gap-2">
      <div className="space-y-2">
        <FormField id={`adjust-product-${index}`} label="Product">
          <NativeSelect
            value={row.productId}
            onChange={(e) => onChange({ productId: e.target.value, batchId: '' })}
          >
            <option value="">Choose a product</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {product?.trackBatches && (
          <NativeSelect
            aria-label="Batch"
            value={row.batchId}
            onChange={(e) => onChange({ batchId: e.target.value })}
          >
            <option value="">{counting ? 'All batches' : 'First expiry first'}</option>
            {batches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.batchNumber} ({b.quantity}
                {b.expiresOn ? `, exp. ${b.expiresOn}` : ''})
              </option>
            ))}
          </NativeSelect>
        )}
      </div>
      <FormField
        id={`adjust-value-${index}`}
        label={product && product.unit !== 'pcs' ? product.unit : counting ? 'Count' : 'Change'}
      >
        <Input
          inputMode="decimal"
          value={row.value}
          onChange={(e) => onChange({ value: e.target.value })}
        />
      </FormField>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Remove product"
        disabled={!onRemove}
        onClick={() => onRemove?.()}
      >
        <Trash2 />
      </Button>
    </div>
  );
}
