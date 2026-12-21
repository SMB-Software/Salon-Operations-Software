'use client';

import type {
  Expense,
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpenseStatus,
  ExpenseTotals,
  ExportFormat,
  FileLink,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, saveFile } from '@/lib/api-client';

/**
 * Expenses API (Phase 7). Expenses are edited until voided; a void keeps the
 * row (and its receipts) for the audit trail and drops it from the reports.
 */
export const expenseKeys = {
  all: ['expenses'] as const,
  categories: ['expenses', 'categories'] as const,
  list: (params: object) => ['expenses', 'list', params] as const,
  totals: (params: object) => ['expenses', 'totals', params] as const,
  one: (id: string) => ['expenses', 'one', id] as const,
};

export interface ExpenseFilter {
  branchId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
  status?: ExpenseStatus;
}

export interface ExpenseInput {
  branchId: string;
  categoryId: string;
  expenseDate: string;
  description: string;
  amount: string;
  paymentMethod: ExpensePaymentMethod;
  payee: string | null;
  reference: string | null;
  notes: string | null;
}

export function useExpenseCategories() {
  return useQuery({
    queryKey: expenseKeys.categories,
    queryFn: () => api.get<ExpenseCategory[]>('/expenses/categories'),
  });
}

export function useExpenses(params: ExpenseFilter & { page: number; pageSize: number }) {
  return useQuery({
    queryKey: expenseKeys.list(params),
    queryFn: () => api.list<Expense>('/expenses', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

export function useExpense(id: string | undefined) {
  return useQuery({
    queryKey: expenseKeys.one(id ?? ''),
    queryFn: () => api.get<Expense>(`/expenses/${id}`),
    enabled: Boolean(id),
  });
}

export function useExpenseTotals(params: ExpenseFilter) {
  return useQuery({
    queryKey: expenseKeys.totals(params),
    queryFn: () => api.get<ExpenseTotals>('/expenses/totals', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

/** Expenses feed the finance reports and the dashboard, so those refresh too. */
function useExpenseMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: expenseKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]),
  });
}

export const useCreateExpense = () =>
  useExpenseMutation((input: ExpenseInput) => api.post<Expense>('/expenses', input));

export const useUpdateExpense = () =>
  useExpenseMutation(({ id, ...input }: Partial<ExpenseInput> & { id: string }) =>
    api.patch<Expense>(`/expenses/${id}`, input),
  );

export const useVoidExpense = () =>
  useExpenseMutation(({ id, reason }: { id: string; reason: string }) =>
    api.post<Expense>(`/expenses/${id}/void`, { reason }),
  );

export const useAddReceipt = () =>
  useExpenseMutation(({ id, file }: { id: string; file: File }) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return api.upload<Expense>(`/expenses/${id}/attachments`, form);
  });

export const useRemoveReceipt = () =>
  useExpenseMutation(({ id, attachmentId }: { id: string; attachmentId: string }) =>
    api.delete(`/expenses/${id}/attachments/${attachmentId}`),
  );

/** Opens a receipt in a new tab through a short-lived link. */
export async function openReceipt(expenseId: string, attachmentId: string): Promise<void> {
  // Open the tab first, inside the click, so pop-up blockers allow it.
  const tab = window.open('about:blank', '_blank');
  try {
    const link = await api.get<FileLink>(`/expenses/${expenseId}/attachments/${attachmentId}/link`);
    if (tab) {
      tab.opener = null;
      tab.location.href = link.url;
    } else {
      window.location.assign(link.url);
    }
  } catch (error) {
    tab?.close();
    throw error;
  }
}

function useCategoryMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: expenseKeys.all }),
  });
}

export const useCreateExpenseCategory = () =>
  useCategoryMutation((input: { name: string; description?: string | null }) =>
    api.post<ExpenseCategory>('/expenses/categories', input),
  );

export const useUpdateExpenseCategory = () =>
  useCategoryMutation(({ id, ...input }: { id: string; name?: string; isActive?: boolean }) =>
    api.patch<ExpenseCategory>(`/expenses/categories/${id}`, input),
  );

export function useExportExpenses() {
  return useMutation({
    mutationFn: async (params: ExpenseFilter & { format: ExportFormat }) =>
      saveFile(await api.download('/expenses/export', { query: { ...params } })),
  });
}
