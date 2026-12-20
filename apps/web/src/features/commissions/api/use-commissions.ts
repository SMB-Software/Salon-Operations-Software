'use client';

import type {
  CommissionCalcType,
  CommissionEntry,
  CommissionItemType,
  CommissionRule,
  CommissionStatement,
  CommissionSummary,
  CommissionTier,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Commissions API (Phase 4). Entries are written by the API when invoices
 * are paid, refunded or voided; the UI reads them and manages rules and
 * manual adjustments.
 */
export const commissionKeys = {
  all: ['commissions'] as const,
  rules: ['commissions', 'rules'] as const,
  summary: (params: object) => ['commissions', 'summary', params] as const,
  statement: (params: object) => ['commissions', 'statement', params] as const,
};

export interface CommissionRuleInput {
  name: string;
  itemType: CommissionItemType;
  employeeId?: string | null;
  serviceId?: string | null;
  categoryId?: string | null;
  calcType: CommissionCalcType;
  rate?: string | null;
  fixedAmount?: string | null;
  tiers?: CommissionTier[];
  isActive?: boolean;
}

export interface CommissionRange {
  from: string;
  to: string;
  branchId?: string;
}

export function useCommissionRules(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: commissionKeys.rules,
    queryFn: () => api.get<CommissionRule[]>('/commissions/rules'),
    enabled: options.enabled ?? true,
  });
}

export function useCommissionSummary(params: CommissionRange) {
  return useQuery({
    queryKey: commissionKeys.summary(params),
    queryFn: () => api.get<CommissionSummary>('/commissions/summary', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

/** Without an employee id: the caller's own statement. */
export function useCommissionStatement(params: CommissionRange & { employeeId?: string }) {
  return useQuery({
    queryKey: commissionKeys.statement(params),
    queryFn: () => api.get<CommissionStatement>('/commissions/statement', { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

function useCommissionMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: commissionKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['payroll'] }),
      ]);
    },
  });
}

export const useCreateCommissionRule = () =>
  useCommissionMutation((input: CommissionRuleInput) =>
    api.post<CommissionRule>('/commissions/rules', input),
  );

export const useUpdateCommissionRule = () =>
  useCommissionMutation(({ id, ...input }: Partial<CommissionRuleInput> & { id: string }) =>
    api.patch<CommissionRule>(`/commissions/rules/${id}`, input),
  );

export const useCommissionAdjustment = () =>
  useCommissionMutation((input: { employeeId: string; amount: string; reason: string }) =>
    api.post<CommissionEntry>('/commissions/adjustments', input),
  );
