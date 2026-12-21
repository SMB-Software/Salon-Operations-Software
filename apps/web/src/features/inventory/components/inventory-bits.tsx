'use client';

import {
  isPositiveQuantity,
  isSignedQuantity,
  type PaginationMeta,
  type PurchaseOrderStatus,
  type StockMovementType,
  type StockTransferStatus,
} from '@salon/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { useSessionStore } from '@/stores/session-store';
import { useProducts } from '../api/use-inventory';

/** The branches the user works at (the header selection first). */
export function useInventoryBranches() {
  const me = useSessionStore((s) => s.me);
  const selected = useSessionStore((s) => s.branchId);
  const branches = me?.branches ?? [];
  return { branches, defaultId: selected ?? branches[0]?.id ?? null };
}

export function BranchSelect({
  id,
  value,
  onChange,
  allowAll = false,
  className,
}: {
  id?: string;
  value: string | null;
  onChange: (branchId: string | null) => void;
  /** Offer "All branches" (value null). */
  allowAll?: boolean;
  className?: string;
}) {
  const { branches } = useInventoryBranches();
  return (
    <NativeSelect
      id={id}
      aria-label={id ? undefined : 'Branch'}
      className={className}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {allowAll && <option value="">All branches</option>}
      {branches.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Active products to pick from (up to 100: the API's page size). */
export function useProductOptions(kind?: 'retail' | 'consumable', enabled = true) {
  return useProducts({ pageSize: 100, active: true, kind }, { enabled });
}

export function Pager({
  meta,
  page,
  onPage,
}: {
  meta: PaginationMeta | undefined;
  page: number;
  onPage: (page: number) => void;
}) {
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
      <span>
        Page {meta.page} of {meta.totalPages}
      </span>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft />
      </Button>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Next page"
        disabled={page >= meta.totalPages}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}

/** "12", "0.5 ml", "3 pcs". */
export const quantity = (value: string, unit?: string) =>
  unit && unit !== 'pcs' ? `${value} ${unit}` : value;

/** A business date (YYYY-MM-DD) in the user's locale. */
export const formatDay = (date: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

export const validQuantity = (value: string) => isPositiveQuantity(value.trim());
export const validChange = (value: string) => isSignedQuantity(value.trim()) && Number(value) !== 0;

export const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  RECEIPT: 'Received',
  SALE: 'Sold',
  SALE_RETURN: 'Sale returned',
  CONSUMPTION: 'Used in service',
  CONSUMPTION_RETURN: 'Service voided',
  ADJUSTMENT: 'Adjusted',
  TRANSFER_OUT: 'Sent',
  TRANSFER_IN: 'Arrived',
};

const ORDER_STATUS: Record<
  PurchaseOrderStatus,
  { label: string; variant: 'muted' | 'info' | 'warning' | 'success' | 'destructive' }
> = {
  DRAFT: { label: 'Draft', variant: 'muted' },
  ORDERED: { label: 'Ordered', variant: 'info' },
  PARTIALLY_RECEIVED: { label: 'Part received', variant: 'warning' },
  RECEIVED: { label: 'Received', variant: 'success' },
  CLOSED: { label: 'Closed', variant: 'muted' },
  CANCELLED: { label: 'Cancelled', variant: 'destructive' },
};

export function OrderStatusBadge({ status }: { status: PurchaseOrderStatus }) {
  const { label, variant } = ORDER_STATUS[status];
  return <Badge variant={variant}>{label}</Badge>;
}

const TRANSFER_STATUS: Record<
  StockTransferStatus,
  { label: string; variant: 'info' | 'success' | 'destructive' }
> = {
  IN_TRANSIT: { label: 'In transit', variant: 'info' },
  RECEIVED: { label: 'Received', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'destructive' },
};

export function TransferStatusBadge({ status }: { status: StockTransferStatus }) {
  const { label, variant } = TRANSFER_STATUS[status];
  return <Badge variant={variant}>{label}</Badge>;
}
