'use client';

import {
  isMoney,
  lineCost,
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrder,
  type PurchaseOrderStatus,
  RECEIVABLE_PO_STATUSES,
  sumMoney,
} from '@salon/shared';
import { ClipboardList, Loader2, PackageCheck, Plus, Trash2 } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
import { usePermission } from '@/stores/session-store';
import {
  newIdempotencyKey,
  type ReceiptInput,
  useCreateOrder,
  useFinishOrder,
  useGoodsReceipts,
  usePlaceOrder,
  usePurchaseOrder,
  usePurchaseOrders,
  useReceiveGoods,
  useSuppliers,
} from '../api/use-inventory';
import {
  BranchSelect,
  formatDay,
  OrderStatusBadge,
  Pager,
  quantity,
  useInventoryBranches,
  useProductOptions,
  validQuantity,
} from './inventory-bits';
import { InventoryNav } from './inventory-nav';

const STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  DRAFT: 'Drafts',
  ORDERED: 'Ordered',
  PARTIALLY_RECEIVED: 'Part received',
  RECEIVED: 'Received',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

/**
 * Buying stock: purchase orders to suppliers, filled by goods receipts
 * (partial deliveries allowed), and goods received without an order.
 */
export function PurchasingPanel() {
  const ctx = useFormatContext();
  const canManage = usePermission('purchase-orders.manage');
  const canReceive = usePermission('purchase-orders.receive');
  const [status, setStatus] = useState<PurchaseOrderStatus | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [receiving, setReceiving] = useState<PurchaseOrder | 'free' | null>(null);
  const deferred = useDeferredValue(search.trim());
  const orders = usePurchaseOrders({
    page,
    pageSize: 20,
    status: status || undefined,
    search: deferred || undefined,
  });
  const receipts = useGoodsReceipts({ pageSize: 10 });

  const actions = (
    <div className="flex flex-wrap gap-2">
      {canReceive && (
        <Button variant="outline" onClick={() => setReceiving('free')}>
          <PackageCheck aria-hidden />
          Receive without order
        </Button>
      )}
      {canManage && (
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden />
          New order
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Order from suppliers and receive what arrives."
        actions={actions}
      />
      <InventoryNav />

      <div className="flex flex-col gap-3 sm:flex-row">
        <Input
          type="search"
          placeholder="Search by number or supplier"
          aria-label="Search purchase orders"
          className="sm:max-w-xs"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <NativeSelect
          aria-label="Status"
          className="sm:w-48"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as PurchaseOrderStatus | '');
            setPage(1);
          }}
        >
          <option value="">All orders</option>
          {PURCHASE_ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
      </div>

      {orders.isError ? (
        <QueryError error={orders.error} onRetry={() => void orders.refetch()} />
      ) : !orders.data ? (
        <Skeleton className="h-64 w-full" />
      ) : orders.data.items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={deferred || status ? 'No matching orders' : 'No purchase orders yet'}
          description="Draft an order to a supplier, place it, then receive the goods as they arrive."
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead className="hidden sm:table-cell">Supplier</TableHead>
                  <TableHead className="hidden md:table-cell">Branch</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.data.items.map((o) => (
                  <TableRow key={o.id} className="relative">
                    <TableCell className="font-medium">
                      <button
                        type="button"
                        className="text-left after:absolute after:inset-0 hover:underline focus-visible:underline focus-visible:outline-none"
                        onClick={() => setOpenId(o.id)}
                      >
                        {o.number}
                      </button>
                      <span className="block text-xs text-muted-foreground sm:hidden">
                        {o.supplier.name}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{o.supplier.name}</TableCell>
                    <TableCell className="hidden md:table-cell">{o.branch.name}</TableCell>
                    <TableCell>
                      <OrderStatusBadge status={o.status} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(o.total, ctx)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pager meta={orders.data.meta} page={page} onPage={setPage} />
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Latest goods received</CardTitle>
        </CardHeader>
        <CardContent>
          {receipts.isError ? (
            <QueryError error={receipts.error} onRetry={() => void receipts.refetch()} />
          ) : !receipts.data ? (
            <Skeleton className="h-24 w-full" />
          ) : receipts.data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing received yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {receipts.data.items.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{r.number}</span>{' '}
                    <span className="text-muted-foreground">
                      {formatDay(r.receivedOn, ctx.locale)} · {r.branch.name}
                      {r.purchaseOrder ? ` · ${r.purchaseOrder.number}` : ''}
                      {r.supplier ? ` · ${r.supplier.name}` : ''}
                    </span>
                  </span>
                  <span className="tabular-nums">{formatMoney(r.total, ctx)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {creating && <OrderDialog onClose={() => setCreating(false)} onCreated={setOpenId} />}
      {openId && (
        <OrderDetailDialog
          id={openId}
          onClose={() => setOpenId(null)}
          onReceive={(order) => {
            setOpenId(null);
            setReceiving(order);
          }}
        />
      )}
      {receiving && (
        <ReceiveDialog
          order={receiving === 'free' ? null : receiving}
          onClose={() => setReceiving(null)}
        />
      )}
    </div>
  );
}

interface OrderRow {
  productId: string;
  quantity: string;
  unitCost: string;
}

function OrderDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const ctx = useFormatContext();
  const { defaultId } = useInventoryBranches();
  const suppliers = useSuppliers({ pageSize: 100, active: true });
  const products = useProductOptions();
  const create = useCreateOrder();
  const [branchId, setBranchId] = useState<string | null>(defaultId);
  const [supplierId, setSupplierId] = useState('');
  const [expectedOn, setExpectedOn] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<OrderRow[]>([{ productId: '', quantity: '', unitCost: '' }]);
  const [failure, setFailure] = useState<string | null>(null);

  const ids = rows.map((r) => r.productId);
  const duplicate = ids.some((id, i) => id && ids.indexOf(id) !== i);
  const costOf = (row: OrderRow) =>
    row.unitCost || products.data?.items.find((p) => p.id === row.productId)?.costPrice || '0.00';
  const valid =
    Boolean(branchId && supplierId) &&
    rows.length > 0 &&
    !duplicate &&
    rows.every(
      (r) => r.productId && validQuantity(r.quantity) && (r.unitCost === '' || isMoney(r.unitCost)),
    );
  const total = valid ? sumMoney(rows.map((r) => lineCost(r.quantity.trim(), costOf(r)))) : null;

  const setRow = (index: number, patch: Partial<OrderRow>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const submit = () =>
    create.mutate(
      {
        branchId: branchId!,
        supplierId,
        expectedOn: expectedOn || null,
        notes: notes.trim() || null,
        lines: rows.map((r) => ({
          productId: r.productId,
          quantity: r.quantity.trim(),
          ...(r.unitCost ? { unitCost: r.unitCost } : {}),
        })),
      },
      {
        onSuccess: (order) => {
          toast.success(`Draft ${order.number} saved`);
          onClose();
          onCreated(order.id);
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New purchase order</DialogTitle>
          <DialogDescription>
            Saved as a draft; place it with the supplier when it is ready.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="order-branch" label="Deliver to">
              <BranchSelect value={branchId} onChange={setBranchId} />
            </FormField>
            <FormField id="order-supplier" label="Supplier">
              <NativeSelect value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">Choose a supplier</option>
                {suppliers.data?.items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="order-expected" label="Expected on (optional)">
              <Input
                type="date"
                value={expectedOn}
                onChange={(e) => setExpectedOn(e.target.value)}
              />
            </FormField>
          </div>
          {suppliers.data?.items.length === 0 && (
            <FormAlert>Add a supplier under Suppliers first.</FormAlert>
          )}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Lines</legend>
            {rows.map((row, i) => {
              const product = products.data?.items.find((p) => p.id === row.productId);
              return (
                <div key={i} className="grid grid-cols-[1fr_5rem_6rem_auto] items-end gap-2">
                  <FormField id={`order-product-${i}`} label="Product">
                    <NativeSelect
                      value={row.productId}
                      onChange={(e) => setRow(i, { productId: e.target.value })}
                    >
                      <option value="">Choose</option>
                      {products.data?.items.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  <FormField id={`order-quantity-${i}`} label={product?.unit ?? 'Qty'}>
                    <Input
                      inputMode="decimal"
                      value={row.quantity}
                      onChange={(e) => setRow(i, { quantity: e.target.value })}
                    />
                  </FormField>
                  <FormField id={`order-cost-${i}`} label="Unit cost">
                    <Input
                      inputMode="decimal"
                      placeholder={product?.costPrice ?? '0.00'}
                      value={row.unitCost}
                      onChange={(e) => setRow(i, { unitCost: e.target.value.trim() })}
                    />
                  </FormField>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove line"
                    disabled={rows.length === 1}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
            {duplicate && <p className="text-sm text-destructive">List each product once.</p>}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRows([...rows, { productId: '', quantity: '', unitCost: '' }])}
            >
              <Plus aria-hidden />
              Add a line
            </Button>
            {total && (
              <p className="text-right text-sm">
                Total <span className="font-medium tabular-nums">{formatMoney(total, ctx)}</span>
              </p>
            )}
          </fieldset>
          <FormField id="order-notes" label="Notes (optional)">
            <Textarea
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save draft
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OrderDetailDialog({
  id,
  onClose,
  onReceive,
}: {
  id: string;
  onClose: () => void;
  onReceive: (order: PurchaseOrder) => void;
}) {
  const ctx = useFormatContext();
  const canManage = usePermission('purchase-orders.manage');
  const canReceive = usePermission('purchase-orders.receive');
  const order = usePurchaseOrder(id);
  const place = usePlaceOrder();
  const finish = useFinishOrder();
  const [ending, setEnding] = useState<'cancel' | 'close' | null>(null);
  const [reason, setReason] = useState('');
  const pending = place.isPending || finish.isPending;
  const o = order.data;

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{o ? o.number : 'Purchase order'}</DialogTitle>
          <DialogDescription>
            {o ? `${o.supplier.name} · deliver to ${o.branch.name}` : 'Loading…'}
          </DialogDescription>
        </DialogHeader>
        {order.isError ? (
          <QueryError error={order.error} onRetry={() => void order.refetch()} />
        ) : !o ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <OrderStatusBadge status={o.status} />
              {o.expectedOn && (
                <span className="text-muted-foreground">
                  Expected {formatDay(o.expectedOn, ctx.locale)}
                </span>
              )}
              {o.closeReason && <span className="text-muted-foreground">· {o.closeReason}</span>}
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Ordered</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {o.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.product.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {quantity(l.quantity, l.product.unit)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{l.receivedQuantity}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {formatMoney(l.lineTotal, ctx)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-right text-sm">
              Total <span className="font-medium tabular-nums">{formatMoney(o.total, ctx)}</span>
            </p>
            {o.receipts.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Received on{' '}
                {o.receipts
                  .map((r) => `${r.number} (${formatDay(r.receivedOn, ctx.locale)})`)
                  .join(', ')}
              </p>
            )}
            {o.notes && <p className="text-sm whitespace-pre-line">{o.notes}</p>}

            {ending && (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (reason.trim().length < 3) return;
                  finish.mutate(
                    { id: o.id, action: ending, reason: reason.trim() },
                    {
                      onSuccess: () => {
                        toast.success(ending === 'cancel' ? 'Order cancelled' : 'Order closed');
                        setEnding(null);
                      },
                      onError: (error) => toast.error(errorMessage(error)),
                    },
                  );
                }}
              >
                <FormField
                  id="order-end-reason"
                  label={ending === 'cancel' ? 'Why cancel it?' : 'Why will the rest not come?'}
                >
                  <Input
                    autoFocus
                    maxLength={255}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </FormField>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setEnding(null)}>
                    Back
                  </Button>
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={reason.trim().length < 3 || finish.isPending}
                  >
                    {ending === 'cancel' ? 'Cancel order' : 'Close order'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
        {o && !ending && (
          <DialogFooter className="flex-wrap gap-2">
            {canManage && (o.status === 'DRAFT' || o.status === 'ORDERED') && (
              <Button variant="outline" onClick={() => setEnding('cancel')}>
                Cancel order
              </Button>
            )}
            {canManage && o.status === 'PARTIALLY_RECEIVED' && (
              <Button variant="outline" onClick={() => setEnding('close')}>
                Close order
              </Button>
            )}
            {canManage && o.status === 'DRAFT' && (
              <Button
                disabled={place.isPending}
                onClick={() =>
                  place.mutate(o.id, {
                    onSuccess: () => toast.success(`${o.number} placed with ${o.supplier.name}`),
                    onError: (error) => toast.error(errorMessage(error)),
                  })
                }
              >
                {place.isPending && <Loader2 className="animate-spin" aria-hidden />}
                Place order
              </Button>
            )}
            {canReceive && RECEIVABLE_PO_STATUSES.includes(o.status) && (
              <Button onClick={() => onReceive(o)}>
                <PackageCheck aria-hidden />
                Receive goods
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface ReceiveRow {
  productId: string;
  purchaseOrderLineId?: string;
  quantity: string;
  unitCost: string;
  batchNumber: string;
  expiresOn: string;
}

/** Goods arriving: against an order (what is still to come is prefilled) or without one. */
function ReceiveDialog({ order, onClose }: { order: PurchaseOrder | null; onClose: () => void }) {
  const ctx = useFormatContext();
  const { defaultId } = useInventoryBranches();
  const products = useProductOptions();
  const suppliers = useSuppliers({ pageSize: 100, active: true }, { enabled: !order });
  const receive = useReceiveGoods();
  const [key] = useState(newIdempotencyKey);
  const [branchId, setBranchId] = useState<string | null>(order?.branch.id ?? defaultId);
  const [supplierId, setSupplierId] = useState('');
  const [reference, setReference] = useState('');
  const [rows, setRows] = useState<ReceiveRow[]>(
    order
      ? order.lines
          .filter((l) => Number(l.outstanding) > 0)
          .map((l) => ({
            productId: l.product.id,
            purchaseOrderLineId: l.id,
            quantity: l.outstanding,
            unitCost: '',
            batchNumber: '',
            expiresOn: '',
          }))
      : [{ productId: '', quantity: '', unitCost: '', batchNumber: '', expiresOn: '' }],
  );
  const [failure, setFailure] = useState<string | null>(null);

  const productOf = (id: string) => products.data?.items.find((p) => p.id === id);
  const valid =
    Boolean(branchId) &&
    rows.length > 0 &&
    rows.every((r) => {
      const product = productOf(r.productId);
      return (
        r.productId &&
        validQuantity(r.quantity) &&
        (r.unitCost === '' || isMoney(r.unitCost)) &&
        (!product?.trackBatches || r.batchNumber.trim().length > 0)
      );
    });

  const setRow = (index: number, patch: Partial<ReceiveRow>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const submit = () => {
    const input: ReceiptInput & { key: string } = {
      key,
      branchId: branchId!,
      ...(order ? { purchaseOrderId: order.id } : supplierId ? { supplierId } : {}),
      supplierReference: reference.trim() || null,
      lines: rows.map((r) => ({
        productId: r.productId,
        ...(r.purchaseOrderLineId ? { purchaseOrderLineId: r.purchaseOrderLineId } : {}),
        quantity: r.quantity.trim(),
        ...(r.unitCost ? { unitCost: r.unitCost } : {}),
        ...(r.batchNumber.trim()
          ? { batchNumber: r.batchNumber.trim(), expiresOn: r.expiresOn || null }
          : {}),
      })),
    };
    receive.mutate(input, {
      onSuccess: (receipt) => {
        toast.success(`${receipt.number}: ${formatMoney(receipt.total, ctx)} received`);
        onClose();
      },
      onError: (error) => setFailure(errorMessage(error)),
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !receive.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{order ? `Receive against ${order.number}` : 'Receive goods'}</DialogTitle>
          <DialogDescription>
            What arrived goes into stock now. Leave a line’s cost empty to use the order’s (or the
            product’s) cost.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            {!order && (
              <FormField id="receive-branch" label="Branch">
                <BranchSelect value={branchId} onChange={setBranchId} />
              </FormField>
            )}
            {!order && (
              <FormField id="receive-supplier" label="Supplier (optional)">
                <NativeSelect value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">None</option>
                  {suppliers.data?.items.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            )}
            <FormField id="receive-reference" label="Delivery note no. (optional)">
              <Input
                maxLength={100}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </FormField>
          </div>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Received</legend>
            {rows.length === 0 && (
              <p className="text-sm text-muted-foreground">Everything on this order has arrived.</p>
            )}
            {rows.map((row, i) => {
              const product = productOf(row.productId);
              return (
                <div key={i} className="space-y-2 rounded-md border p-3">
                  <div className="grid grid-cols-[1fr_5rem_6rem_auto] items-end gap-2">
                    <FormField id={`receive-product-${i}`} label="Product">
                      <NativeSelect
                        disabled={Boolean(row.purchaseOrderLineId)}
                        value={row.productId}
                        onChange={(e) => setRow(i, { productId: e.target.value })}
                      >
                        <option value="">Choose</option>
                        {products.data?.items.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </FormField>
                    <FormField id={`receive-quantity-${i}`} label={product?.unit ?? 'Qty'}>
                      <Input
                        inputMode="decimal"
                        value={row.quantity}
                        onChange={(e) => setRow(i, { quantity: e.target.value })}
                      />
                    </FormField>
                    <FormField id={`receive-cost-${i}`} label="Unit cost">
                      <Input
                        inputMode="decimal"
                        placeholder={product?.costPrice ?? ''}
                        value={row.unitCost}
                        onChange={(e) => setRow(i, { unitCost: e.target.value.trim() })}
                      />
                    </FormField>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove line"
                      onClick={() => setRows(rows.filter((_, j) => j !== i))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  {product?.trackBatches && (
                    <div className="grid grid-cols-2 gap-2">
                      <FormField id={`receive-batch-${i}`} label="Batch no.">
                        <Input
                          maxLength={64}
                          value={row.batchNumber}
                          onChange={(e) => setRow(i, { batchNumber: e.target.value })}
                        />
                      </FormField>
                      <FormField id={`receive-expiry-${i}`} label="Expires (optional)">
                        <Input
                          type="date"
                          value={row.expiresOn}
                          onChange={(e) => setRow(i, { expiresOn: e.target.value })}
                        />
                      </FormField>
                    </div>
                  )}
                </div>
              );
            })}
            {!order && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setRows([
                    ...rows,
                    { productId: '', quantity: '', unitCost: '', batchNumber: '', expiresOn: '' },
                  ])
                }
              >
                <Plus aria-hidden />
                Add a line
              </Button>
            )}
          </fieldset>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || receive.isPending}>
              {receive.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Receive into stock
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
