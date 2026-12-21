'use client';

import type {
  BatchLevel,
  GoodsReceipt,
  InventorySettings,
  Product,
  ProductCategory,
  PurchaseOrder,
  PurchaseOrderStatus,
  PurchaseOrderSummary,
  RetailProduct,
  ServiceRecipe,
  StockAdjustment,
  StockAdjustmentReason,
  StockLevel,
  StockMovement,
  StockMovementType,
  StockTransfer,
  StockTransferStatus,
  Supplier,
} from '@salon/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Inventory and suppliers API (Phase 6). Stock moves only through documents:
 * goods receipts, adjustments, transfers, and sales at the till (the sales
 * API takes stock for retail products and services' recipes). The POSTs that
 * move stock carry an Idempotency-Key, one per attempt, so a retry is safe.
 */
export const inventoryKeys = {
  all: ['inventory'] as const,
  categories: ['inventory', 'categories'] as const,
  products: (params: object) => ['inventory', 'products', params] as const,
  retail: (branchId: string) => ['inventory', 'retail', branchId] as const,
  recipes: ['inventory', 'recipes'] as const,
  settings: ['inventory', 'settings'] as const,
  stock: (params: object) => ['inventory', 'stock', params] as const,
  low: (branchId: string | null) => ['inventory', 'low', branchId] as const,
  movements: (params: object) => ['inventory', 'movements', params] as const,
  batches: (branchId: string, productId: string) =>
    ['inventory', 'batches', branchId, productId] as const,
  adjustments: (params: object) => ['inventory', 'adjustments', params] as const,
  transfers: (params: object) => ['inventory', 'transfers', params] as const,
  destinations: ['inventory', 'destinations'] as const,
  orders: (params: object) => ['inventory', 'orders', params] as const,
  order: (id: string) => ['inventory', 'order', id] as const,
  receipts: (params: object) => ['inventory', 'receipts', params] as const,
  suppliers: (params: object) => ['suppliers', params] as const,
};

const withKey = (key: string) => ({ headers: { 'Idempotency-Key': key } });

/** A fresh key per attempt (kept by the caller while retrying the same attempt). */
export const newIdempotencyKey = (): string => crypto.randomUUID();

// --- Catalogue -----------------------------------------------------------------

export interface ProductInput {
  name: string;
  categoryId?: string | null;
  description?: string | null;
  sku?: string | null;
  barcode?: string | null;
  unit?: string;
  isRetail?: boolean;
  isConsumable?: boolean;
  retailPrice?: string | null;
  costPrice?: string | null;
  trackBatches?: boolean;
  reorderLevel?: string | null;
  isActive?: boolean;
}

export interface ProductParams {
  page?: number;
  pageSize?: number;
  search?: string;
  categoryId?: string;
  kind?: 'retail' | 'consumable';
  active?: boolean;
}

export function useProductCategories(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryKeys.categories,
    queryFn: () => api.get<ProductCategory[]>('/inventory/categories'),
    enabled: options.enabled ?? true,
  });
}

export function useProducts(params: ProductParams, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryKeys.products(params),
    queryFn: () => api.list<Product>('/inventory/products', { query: { ...params } }),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

/** The till's product list at a branch. */
export function useRetailProducts(branchId: string | null, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryKeys.retail(branchId ?? ''),
    queryFn: () => api.get<RetailProduct[]>('/inventory/products/retail', { query: { branchId } }),
    enabled: Boolean(branchId) && (options.enabled ?? true),
  });
}

function useInventoryMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
  });
}

export const useCreateCategory = () =>
  useInventoryMutation((input: { name: string; sortOrder?: number }) =>
    api.post<ProductCategory>('/inventory/categories', input),
  );

export const useUpdateCategory = () =>
  useInventoryMutation(({ id, ...input }: { id: string; name?: string; sortOrder?: number }) =>
    api.patch<ProductCategory>(`/inventory/categories/${id}`, input),
  );

export const useDeleteCategory = () =>
  useInventoryMutation((id: string) => api.delete(`/inventory/categories/${id}`));

export const useCreateProduct = () =>
  useInventoryMutation((input: ProductInput) => api.post<Product>('/inventory/products', input));

export const useUpdateProduct = () =>
  useInventoryMutation(({ id, ...input }: Partial<ProductInput> & { id: string }) =>
    api.patch<Product>(`/inventory/products/${id}`, input),
  );

export function useRecipes(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryKeys.recipes,
    queryFn: () => api.get<ServiceRecipe[]>('/inventory/service-recipes'),
    enabled: options.enabled ?? true,
  });
}

export const useSetRecipe = () =>
  useInventoryMutation(
    ({
      serviceId,
      items,
    }: {
      serviceId: string;
      items: { productId: string; quantity: string }[];
    }) => api.put<ServiceRecipe>(`/inventory/service-recipes/${serviceId}`, { items }),
  );

export function useInventorySettings(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryKeys.settings,
    queryFn: () => api.get<InventorySettings>('/inventory/settings'),
    enabled: options.enabled ?? true,
  });
}

export const useUpdateInventorySettings = () =>
  useInventoryMutation((input: InventorySettings) =>
    api.put<InventorySettings>('/inventory/settings', input),
  );

// --- Stock ---------------------------------------------------------------------

export interface StockParams {
  branchId: string;
  page?: number;
  pageSize?: number;
  search?: string;
  categoryId?: string;
  low?: boolean;
}

export function useStockLevels(params: StockParams | null) {
  return useQuery({
    queryKey: inventoryKeys.stock(params ?? {}),
    queryFn: () => api.list<StockLevel>('/inventory/stock', { query: { ...params } }),
    placeholderData: keepPreviousData,
    enabled: Boolean(params?.branchId),
  });
}

/** Low-stock alerts at a branch, or every branch the user works at (null). */
export function useLowStock(branchId: string | null, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryKeys.low(branchId),
    queryFn: () =>
      api.get<StockLevel[]>('/inventory/stock/low', {
        query: branchId ? { branchId } : undefined,
      }),
    enabled: options.enabled ?? true,
  });
}

export interface MovementParams {
  branchId?: string;
  productId?: string;
  type?: StockMovementType;
  from?: string;
  to?: string;
}

export function useStockMovements(params: MovementParams) {
  return useInfiniteQuery({
    queryKey: inventoryKeys.movements(params),
    queryFn: ({ pageParam }) =>
      api.cursor<StockMovement>('/inventory/stock/movements', {
        query: { ...params, limit: 50, cursor: pageParam },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
}

export function useBatches(branchId: string | null, productId: string | null) {
  return useQuery({
    queryKey: inventoryKeys.batches(branchId ?? '', productId ?? ''),
    queryFn: () =>
      api.get<BatchLevel[]>('/inventory/stock/batches', { query: { branchId, productId } }),
    enabled: Boolean(branchId && productId),
  });
}

export const useSetReorderLevel = () =>
  useInventoryMutation(
    (input: { branchId: string; productId: string; reorderLevel: string | null }) =>
      api.patch<StockLevel>('/inventory/stock/reorder-level', input),
  );

export interface AdjustmentInput {
  branchId: string;
  reason: StockAdjustmentReason;
  note?: string | null;
  lines: { productId: string; batchId?: string; quantity?: string; countedQuantity?: string }[];
}

export const useCreateAdjustment = () =>
  useInventoryMutation(({ key, ...input }: AdjustmentInput & { key: string }) =>
    api.post<StockAdjustment>('/inventory/adjustments', input, withKey(key)),
  );

export function useAdjustments(params: { branchId?: string; page?: number; pageSize?: number }) {
  return useQuery({
    queryKey: inventoryKeys.adjustments(params),
    queryFn: () => api.list<StockAdjustment>('/inventory/adjustments', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

// --- Transfers -----------------------------------------------------------------

export interface TransferParams {
  branchId?: string;
  status?: StockTransferStatus;
  page?: number;
  pageSize?: number;
}

export function useTransfers(params: TransferParams) {
  return useQuery({
    queryKey: inventoryKeys.transfers(params),
    queryFn: () => api.list<StockTransfer>('/inventory/transfers', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

export function useTransferDestinations(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryKeys.destinations,
    queryFn: () =>
      api.get<{ id: string; name: string; code: string }[]>('/inventory/transfers/destinations'),
    enabled: options.enabled ?? true,
  });
}

export interface TransferInput {
  fromBranchId: string;
  toBranchId: string;
  notes?: string | null;
  lines: { productId: string; quantity: string; batchId?: string }[];
}

export const useSendTransfer = () =>
  useInventoryMutation(({ key, ...input }: TransferInput & { key: string }) =>
    api.post<StockTransfer>('/inventory/transfers', input, withKey(key)),
  );

export const useReceiveTransfer = () =>
  useInventoryMutation((id: string) =>
    api.post<StockTransfer>(`/inventory/transfers/${id}/receive`),
  );

export const useCancelTransfer = () =>
  useInventoryMutation(({ id, reason }: { id: string; reason: string }) =>
    api.post<StockTransfer>(`/inventory/transfers/${id}/cancel`, { reason }),
  );

// --- Purchasing ----------------------------------------------------------------

export interface OrderParams {
  branchId?: string;
  supplierId?: string;
  status?: PurchaseOrderStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface OrderInput {
  branchId: string;
  supplierId: string;
  expectedOn?: string | null;
  notes?: string | null;
  lines: { productId: string; quantity: string; unitCost?: string }[];
}

export function usePurchaseOrders(params: OrderParams) {
  return useQuery({
    queryKey: inventoryKeys.orders(params),
    queryFn: () =>
      api.list<PurchaseOrderSummary>('/inventory/purchase-orders', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

export function usePurchaseOrder(id: string | null) {
  return useQuery({
    queryKey: inventoryKeys.order(id ?? ''),
    queryFn: () => api.get<PurchaseOrder>(`/inventory/purchase-orders/${id}`),
    enabled: Boolean(id),
  });
}

export const useCreateOrder = () =>
  useInventoryMutation((input: OrderInput) =>
    api.post<PurchaseOrder>('/inventory/purchase-orders', input),
  );

export const useUpdateOrder = () =>
  useInventoryMutation(({ id, ...input }: Partial<Omit<OrderInput, 'branchId'>> & { id: string }) =>
    api.patch<PurchaseOrder>(`/inventory/purchase-orders/${id}`, input),
  );

export const usePlaceOrder = () =>
  useInventoryMutation((id: string) =>
    api.post<PurchaseOrder>(`/inventory/purchase-orders/${id}/order`),
  );

export const useFinishOrder = () =>
  useInventoryMutation(
    ({ id, action, reason }: { id: string; action: 'cancel' | 'close'; reason: string }) =>
      api.post<PurchaseOrder>(`/inventory/purchase-orders/${id}/${action}`, { reason }),
  );

export interface ReceiptInput {
  branchId: string;
  purchaseOrderId?: string;
  supplierId?: string;
  supplierReference?: string | null;
  receivedOn?: string;
  notes?: string | null;
  lines: {
    productId: string;
    purchaseOrderLineId?: string;
    quantity: string;
    unitCost?: string;
    batchNumber?: string;
    expiresOn?: string | null;
  }[];
}

export const useReceiveGoods = () =>
  useInventoryMutation(({ key, ...input }: ReceiptInput & { key: string }) =>
    api.post<GoodsReceipt>('/inventory/goods-receipts', input, withKey(key)),
  );

export function useGoodsReceipts(params: {
  branchId?: string;
  purchaseOrderId?: string;
  page?: number;
  pageSize?: number;
}) {
  return useQuery({
    queryKey: inventoryKeys.receipts(params),
    queryFn: () => api.list<GoodsReceipt>('/inventory/goods-receipts', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

// --- Suppliers -----------------------------------------------------------------

export interface SupplierInput {
  name: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  taxNumber?: string | null;
  notes?: string | null;
  isActive?: boolean;
}

export function useSuppliers(
  params: { page?: number; pageSize?: number; search?: string; active?: boolean },
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: inventoryKeys.suppliers(params),
    queryFn: () => api.list<Supplier>('/suppliers', { query: { ...params } }),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

function useSupplierMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['suppliers'] }),
  });
}

export const useCreateSupplier = () =>
  useSupplierMutation((input: SupplierInput) => api.post<Supplier>('/suppliers', input));

export const useUpdateSupplier = () =>
  useSupplierMutation(({ id, ...input }: Partial<SupplierInput> & { id: string }) =>
    api.patch<Supplier>(`/suppliers/${id}`, input),
  );
