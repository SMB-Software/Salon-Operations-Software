'use client';

import type {
  CashDrawerSession,
  CashMovementType,
  CheckoutQueueEntry,
  CheckoutSettings,
  DailySalesReport,
  Discount,
  GiftVoucher,
  GiftVoucherDetail,
  GiftVoucherStatus,
  Invoice,
  InvoiceItemType,
  InvoiceStatus,
  InvoiceSummary,
  PaymentMethod,
  PaymentMethodType,
  Receipt,
  TaxRate,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Sales API (Phase 3). Money-moving POSTs carry an Idempotency-Key: the
 * caller makes one per attempt (newIdempotencyKey) and reuses it on retry,
 * so a dropped connection never charges twice.
 */
export const salesKeys = {
  all: ['sales'] as const,
  settings: (branchId: string) => ['sales', 'checkout-settings', branchId] as const,
  queue: (branchId: string) => ['sales', 'checkout-queue', branchId] as const,
  invoices: (params: object) => ['sales', 'invoices', params] as const,
  invoice: (id: string) => ['sales', 'invoice', id] as const,
  receipt: (id: string) => ['sales', 'receipt', id] as const,
  taxRates: ['sales', 'tax-rates'] as const,
  paymentMethods: ['sales', 'payment-methods'] as const,
  vouchers: (params: object) => ['sales', 'gift-vouchers', params] as const,
  voucher: (code: string) => ['sales', 'gift-voucher', code] as const,
  drawer: (branchId: string) => ['sales', 'drawer', branchId] as const,
  drawerSessions: (params: object) => ['sales', 'drawer-sessions', params] as const,
  dailySales: (params: object) => ['reports', 'daily-sales', params] as const,
};

export const newIdempotencyKey = (): string => crypto.randomUUID();

const withKey = (key: string) => ({ headers: { 'Idempotency-Key': key } });

// --- Inputs -------------------------------------------------------------------

export interface CheckoutItemInput {
  type: InvoiceItemType;
  serviceId?: string;
  appointmentLineId?: string;
  employeeId?: string | null;
  description?: string;
  unitPrice?: string;
  quantity?: number;
  discount?: Discount | null;
  giftVoucher?: { expiresOn?: string | null; recipientName?: string | null };
  /** Phase 5: a package or membership sold, or a package session used. */
  packageId?: string;
  membershipPlanId?: string;
  customerPackageItemId?: string;
  /** Phase 6: a retail product sold (taken from the branch's stock). */
  productId?: string;
}

export interface PaymentInput {
  methodId: string;
  amount: string;
  tenderedAmount?: string | null;
  reference?: string | null;
  giftVoucherCode?: string;
  /** Online deposit payments (Phase 9): the client's paid deposit. */
  bookingDepositId?: string;
}

export interface CheckoutInput {
  branchId: string;
  appointmentId?: string;
  customerId?: string | null;
  guestName?: string | null;
  items: CheckoutItemInput[];
  discount?: Discount | null;
  discountReason?: string | null;
  tips?: { employeeId: string; amount: string }[];
  payments?: PaymentInput[];
  notes?: string | null;
  expectedTotal?: string;
}

export interface InvoiceListParams {
  page?: number;
  search?: string;
  branchId?: string;
  customerId?: string;
  appointmentId?: string;
  pageSize?: number;
  status?: InvoiceStatus[];
  from?: string;
  to?: string;
}

// --- Queries ------------------------------------------------------------------

export function useCheckoutSettings(branchId: string | null) {
  return useQuery({
    queryKey: salesKeys.settings(branchId ?? ''),
    queryFn: () => api.get<CheckoutSettings>('/sales/checkout-settings', { query: { branchId } }),
    enabled: Boolean(branchId),
    staleTime: 60_000,
  });
}

export function useCheckoutQueue(branchId: string | null) {
  return useQuery({
    queryKey: salesKeys.queue(branchId ?? ''),
    queryFn: () => api.get<CheckoutQueueEntry[]>('/sales/checkout-queue', { query: { branchId } }),
    enabled: Boolean(branchId),
    refetchInterval: 60_000,
  });
}

export function useInvoices(params: InvoiceListParams, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: salesKeys.invoices(params),
    queryFn: () =>
      api.list<InvoiceSummary>('/sales/invoices', {
        query: { pageSize: 25, sort: 'issuedAt', order: 'desc', ...params },
      }),
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData,
  });
}

export function useInvoice(id: string) {
  return useQuery({
    queryKey: salesKeys.invoice(id),
    queryFn: () => api.get<Invoice>(`/sales/invoices/${id}`),
  });
}

export function useReceipt(id: string) {
  return useQuery({
    queryKey: salesKeys.receipt(id),
    queryFn: () => api.get<Receipt>(`/sales/invoices/${id}/receipt`),
  });
}

export function useTaxRates() {
  return useQuery({
    queryKey: salesKeys.taxRates,
    queryFn: () => api.get<TaxRate[]>('/sales/tax-rates'),
  });
}

export function usePaymentMethods() {
  return useQuery({
    queryKey: salesKeys.paymentMethods,
    queryFn: () => api.get<PaymentMethod[]>('/sales/payment-methods'),
  });
}

export function useGiftVouchers(params: {
  page?: number;
  search?: string;
  status?: GiftVoucherStatus;
}) {
  return useQuery({
    queryKey: salesKeys.vouchers(params),
    queryFn: () =>
      api.list<GiftVoucher>('/sales/gift-vouchers', {
        query: { pageSize: 25, ...params },
      }),
    placeholderData: keepPreviousData,
  });
}

/** A voucher by code (balance check). Disabled until a plausible code is entered. */
export function useVoucherLookup(code: string) {
  const normalised = code.replace(/[\s-]/g, '').toUpperCase();
  return useQuery({
    queryKey: salesKeys.voucher(normalised),
    queryFn: () =>
      api.get<GiftVoucherDetail>('/sales/gift-vouchers/lookup', { query: { code: normalised } }),
    enabled: normalised.length === 12,
    retry: false,
  });
}

export function useCurrentDrawer(branchId: string | null) {
  return useQuery({
    queryKey: salesKeys.drawer(branchId ?? ''),
    queryFn: () =>
      api.get<CashDrawerSession | null>('/sales/cash-drawer/current', { query: { branchId } }),
    enabled: Boolean(branchId),
  });
}

export function useDrawerSessions(params: { branchId: string | null; page?: number }) {
  return useQuery({
    queryKey: salesKeys.drawerSessions(params),
    queryFn: () =>
      api.list<CashDrawerSession>('/sales/cash-drawer/sessions', {
        query: { pageSize: 10, ...params },
      }),
    enabled: Boolean(params.branchId),
    placeholderData: keepPreviousData,
  });
}

export function useDailySales(
  params: { branchId?: string | null; from: string; to: string },
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: salesKeys.dailySales(params),
    queryFn: () => api.get<DailySalesReport>('/reports/daily-sales', { query: params }),
    enabled: (options.enabled ?? true) && Boolean(params.from && params.to),
    placeholderData: keepPreviousData,
  });
}

// --- Mutations ----------------------------------------------------------------

/** Sales changes touch invoices, the queue, the drawer, vouchers and reports. */
function useSalesMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: salesKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
        queryClient.invalidateQueries({ queryKey: ['appointments'] }),
        queryClient.invalidateQueries({ queryKey: ['calendar'] }),
        // Sales sell and use packages and memberships, and move loyalty points.
        queryClient.invalidateQueries({ queryKey: ['packages'] }),
        queryClient.invalidateQueries({ queryKey: ['memberships'] }),
        queryClient.invalidateQueries({ queryKey: ['loyalty'] }),
      ]);
    },
  });
}

export const useCheckout = () =>
  useSalesMutation(({ key, ...input }: CheckoutInput & { key: string }) =>
    api.post<Invoice>('/sales/invoices', input, withKey(key)),
  );

export const useAddPayments = () =>
  useSalesMutation(({ id, key, payments }: { id: string; key: string; payments: PaymentInput[] }) =>
    api.post<Invoice>(`/sales/invoices/${id}/payments`, { payments }, withKey(key)),
  );

export const useVoidInvoice = () =>
  useSalesMutation(({ id, key, reason }: { id: string; key: string; reason: string }) =>
    api.post<Invoice>(`/sales/invoices/${id}/void`, { reason }, withKey(key)),
  );

export interface RefundInput {
  id: string;
  key: string;
  reason: string;
  /** restockQuantity: units of a product line that came back into stock. */
  items: { invoiceItemId: string; amount: string; restockQuantity?: string }[];
  payments: { methodId: string; amount: string; reference?: string | null }[];
}

export const useRefundInvoice = () =>
  useSalesMutation(({ id, key, ...input }: RefundInput) =>
    api.post<Invoice>(`/sales/invoices/${id}/refunds`, input, withKey(key)),
  );

export const useCreateTaxRate = () =>
  useSalesMutation((input: { name: string; rate: string; sortOrder?: number }) =>
    api.post<TaxRate>('/sales/tax-rates', input),
  );
export const useUpdateTaxRate = () =>
  useSalesMutation(
    ({
      id,
      ...input
    }: {
      id: string;
      name?: string;
      rate?: string;
      isActive?: boolean;
      sortOrder?: number;
    }) => api.patch<TaxRate>(`/sales/tax-rates/${id}`, input),
  );

export const useCreatePaymentMethod = () =>
  useSalesMutation((input: { name: string; type: PaymentMethodType }) =>
    api.post<PaymentMethod>('/sales/payment-methods', input),
  );
export const useUpdatePaymentMethod = () =>
  useSalesMutation(
    ({ id, ...input }: { id: string; name?: string; isActive?: boolean; sortOrder?: number }) =>
      api.patch<PaymentMethod>(`/sales/payment-methods/${id}`, input),
  );

export const useOpenDrawer = () =>
  useSalesMutation((input: { branchId: string; openingFloat: string }) =>
    api.post<CashDrawerSession>('/sales/cash-drawer/sessions', input),
  );
export const useDrawerMovement = () =>
  useSalesMutation(
    ({
      sessionId,
      ...input
    }: {
      sessionId: string;
      type: CashMovementType;
      amount: string;
      reason: string;
    }) => api.post<CashDrawerSession>(`/sales/cash-drawer/sessions/${sessionId}/movements`, input),
  );
export const useCloseDrawer = () =>
  useSalesMutation(
    ({ sessionId, ...input }: { sessionId: string; countedCash: string; note?: string | null }) =>
      api.post<CashDrawerSession>(`/sales/cash-drawer/sessions/${sessionId}/close`, input),
  );
