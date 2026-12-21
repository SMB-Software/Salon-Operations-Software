'use client';

import {
  STOCK_TRANSFER_STATUSES,
  type StockTransfer,
  type StockTransferStatus,
} from '@salon/shared';
import { ArrowLeftRight, Loader2, Plus, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission, useSessionStore } from '@/stores/session-store';
import {
  newIdempotencyKey,
  useCancelTransfer,
  useReceiveTransfer,
  useSendTransfer,
  useTransferDestinations,
  useTransfers,
} from '../api/use-inventory';
import {
  BranchSelect,
  Pager,
  quantity,
  TransferStatusBadge,
  useInventoryBranches,
  useProductOptions,
  validQuantity,
} from './inventory-bits';
import { InventoryNav } from './inventory-nav';

const STATUS_LABELS: Record<StockTransferStatus, string> = {
  IN_TRANSIT: 'In transit',
  RECEIVED: 'Received',
  CANCELLED: 'Cancelled',
};

/**
 * Stock moved between branches: it leaves the sender when sent and arrives
 * when the receiving branch takes it in; the sender can call it back while
 * it is in transit.
 */
export function TransfersPanel() {
  const ctx = useFormatContext();
  const canTransfer = usePermission('inventory.transfer');
  const branches = useSessionStore((s) => s.me?.branches ?? []);
  const [status, setStatus] = useState<StockTransferStatus | ''>('');
  const [page, setPage] = useState(1);
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState<StockTransfer | null>(null);
  const transfers = useTransfers({ page, pageSize: 20, status: status || undefined });
  const receive = useReceiveTransfer();
  const works = (branchId: string) => branches.some((b) => b.id === branchId);

  const sendButton = canTransfer && (
    <Button onClick={() => setSending(true)}>
      <Send aria-hidden />
      Send stock
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Stock sent between branches."
        actions={sendButton}
      />
      <InventoryNav />

      <NativeSelect
        aria-label="Status"
        className="sm:w-48"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value as StockTransferStatus | '');
          setPage(1);
        }}
      >
        <option value="">All transfers</option>
        {STOCK_TRANSFER_STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABELS[s]}
          </option>
        ))}
      </NativeSelect>

      {transfers.isError ? (
        <QueryError error={transfers.error} onRetry={() => void transfers.refetch()} />
      ) : !transfers.data ? (
        <Skeleton className="h-64 w-full" />
      ) : transfers.data.items.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={status ? 'No matching transfers' : 'No transfers yet'}
          description="Send stock from one branch to another; the receiving branch takes it in."
          action={!status ? sendButton : undefined}
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Transfer</TableHead>
                  <TableHead className="hidden md:table-cell">Products</TableHead>
                  <TableHead>Status</TableHead>
                  {canTransfer && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {transfers.data.items.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>
                      <span className="font-medium">{t.number}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t.fromBranch.name} → {t.toBranch.name} ·{' '}
                        {formatDateTime(t.sentAt, ctx, { dateStyle: 'medium' })}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">
                      {t.lines
                        .map((l) => `${quantity(l.quantity, l.product.unit)} × ${l.product.name}`)
                        .join(', ')}
                    </TableCell>
                    <TableCell>
                      <TransferStatusBadge status={t.status} />
                      {t.cancelReason && (
                        <span className="block text-xs text-muted-foreground">
                          {t.cancelReason}
                        </span>
                      )}
                    </TableCell>
                    {canTransfer && (
                      <TableCell>
                        {t.status === 'IN_TRANSIT' && (
                          <div className="flex justify-end gap-1">
                            {works(t.fromBranch.id) && (
                              <Button variant="ghost" size="sm" onClick={() => setCancelling(t)}>
                                Call back
                              </Button>
                            )}
                            {works(t.toBranch.id) && (
                              <Button
                                size="sm"
                                disabled={receive.isPending}
                                onClick={() =>
                                  receive.mutate(t.id, {
                                    onSuccess: () => toast.success(`${t.number} received`),
                                    onError: (error) => toast.error(errorMessage(error)),
                                  })
                                }
                              >
                                Receive
                              </Button>
                            )}
                          </div>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pager meta={transfers.data.meta} page={page} onPage={setPage} />
        </>
      )}

      {sending && <SendDialog onClose={() => setSending(false)} />}
      {cancelling && <CancelDialog transfer={cancelling} onClose={() => setCancelling(null)} />}
    </div>
  );
}

function CancelDialog({ transfer, onClose }: { transfer: StockTransfer; onClose: () => void }) {
  const cancel = useCancelTransfer();
  const [reason, setReason] = useState('');
  const valid = reason.trim().length >= 3;
  return (
    <Dialog open onOpenChange={(open) => !open && !cancel.isPending && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Call back {transfer.number}?</DialogTitle>
          <DialogDescription>The stock goes back to {transfer.fromBranch.name}.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            cancel.mutate(
              { id: transfer.id, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success(`${transfer.number} called back`);
                  onClose();
                },
                onError: (error) => toast.error(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="transfer-cancel-reason" label="Reason">
            <Input
              autoFocus
              maxLength={255}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Back
            </Button>
            <Button type="submit" variant="destructive" disabled={!valid || cancel.isPending}>
              Call back
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface SendRow {
  productId: string;
  quantity: string;
}

function SendDialog({ onClose }: { onClose: () => void }) {
  const { defaultId } = useInventoryBranches();
  const destinations = useTransferDestinations();
  const products = useProductOptions();
  const send = useSendTransfer();
  const [key] = useState(newIdempotencyKey);
  const [fromBranchId, setFrom] = useState<string | null>(defaultId);
  const [toBranchId, setTo] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<SendRow[]>([{ productId: '', quantity: '' }]);
  const [failure, setFailure] = useState<string | null>(null);

  const ids = rows.map((r) => r.productId);
  const duplicate = ids.some((id, i) => id && ids.indexOf(id) !== i);
  const valid =
    Boolean(fromBranchId && toBranchId && fromBranchId !== toBranchId) &&
    !duplicate &&
    rows.every((r) => r.productId && validQuantity(r.quantity));
  const setRow = (index: number, patch: Partial<SendRow>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const submit = () =>
    send.mutate(
      {
        key,
        fromBranchId: fromBranchId!,
        toBranchId,
        notes: notes.trim() || null,
        lines: rows.map((r) => ({ productId: r.productId, quantity: r.quantity.trim() })),
      },
      {
        onSuccess: (transfer) => {
          toast.success(`${transfer.number} sent`);
          onClose();
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && !send.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send stock</DialogTitle>
          <DialogDescription>
            It leaves the sending branch now and arrives when the other branch receives it. Batches
            go first expiry first.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="transfer-from" label="From">
              <BranchSelect value={fromBranchId} onChange={setFrom} />
            </FormField>
            <FormField id="transfer-to" label="To">
              <NativeSelect value={toBranchId} onChange={(e) => setTo(e.target.value)}>
                <option value="">Choose a branch</option>
                {destinations.data
                  ?.filter((b) => b.id !== fromBranchId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </NativeSelect>
            </FormField>
          </div>
          {destinations.data && destinations.data.length < 2 && (
            <FormAlert>The business has one branch: there is nowhere to send stock.</FormAlert>
          )}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Products</legend>
            {rows.map((row, i) => {
              const product = products.data?.items.find((p) => p.id === row.productId);
              return (
                <div key={i} className="grid grid-cols-[1fr_6rem_auto] items-end gap-2">
                  <FormField id={`transfer-product-${i}`} label="Product">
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
                  <FormField id={`transfer-quantity-${i}`} label={product?.unit ?? 'Qty'}>
                    <Input
                      inputMode="decimal"
                      value={row.quantity}
                      onChange={(e) => setRow(i, { quantity: e.target.value })}
                    />
                  </FormField>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove product"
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
              onClick={() => setRows([...rows, { productId: '', quantity: '' }])}
            >
              <Plus aria-hidden />
              Add a product
            </Button>
          </fieldset>
          <FormField id="transfer-notes" label="Notes (optional)">
            <Textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || send.isPending}>
              {send.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Send
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
