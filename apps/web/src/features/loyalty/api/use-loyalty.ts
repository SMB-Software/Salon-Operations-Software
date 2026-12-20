'use client';

import type { LoyaltyAccount, LoyaltyProgram, LoyaltyTransaction } from '@salon/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Loyalty API (Phase 5). Points are earned when a client's sale is paid and
 * spent as a payment method at the till; the balance is the sum of the
 * append-only points ledger.
 */
export const loyaltyKeys = {
  all: ['loyalty'] as const,
  program: ['loyalty', 'program'] as const,
  account: (customerId: string) => ['loyalty', 'account', customerId] as const,
};

export type LoyaltyProgramInput = Omit<LoyaltyProgram, 'updatedAt'>;

export function useLoyaltyProgram(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: loyaltyKeys.program,
    queryFn: () => api.get<LoyaltyProgram>('/loyalty/program'),
    enabled: options.enabled ?? true,
  });
}

export function useLoyaltyAccount(customerId: string | null, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: loyaltyKeys.account(customerId ?? ''),
    queryFn: () => api.get<LoyaltyAccount>(`/loyalty/customers/${customerId}`),
    enabled: Boolean(customerId) && (options.enabled ?? true),
  });
}

export function useUpdateLoyaltyProgram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoyaltyProgramInput) => api.put<LoyaltyProgram>('/loyalty/program', input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: loyaltyKeys.all }),
        // Switching the programme adds or retires the "points" payment method.
        queryClient.invalidateQueries({ queryKey: ['sales'] }),
      ]);
    },
  });
}

export function useAdjustPoints() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      customerId,
      ...input
    }: {
      customerId: string;
      points: number;
      reason: string;
    }) => api.post<LoyaltyTransaction>(`/loyalty/customers/${customerId}/adjustments`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: loyaltyKeys.all }),
  });
}
