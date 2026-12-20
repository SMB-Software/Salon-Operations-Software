'use client';

import type { CustomerMembership, CustomerMembershipStatus, MembershipPlan } from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Memberships API (Phase 5). Memberships are sold at the till; while one is
 * current the pricing engine takes its discount off the client's services.
 */
export const membershipKeys = {
  all: ['memberships'] as const,
  plans: (params: object) => ['memberships', 'plans', params] as const,
  held: (params: object) => ['memberships', 'held', params] as const,
};

export interface PlanInput {
  name: string;
  description?: string | null;
  price: string;
  durationMonths: number;
  discountRate: string;
  isActive?: boolean;
}

export interface CustomerMembershipParams {
  page?: number;
  pageSize?: number;
  customerId?: string;
  status?: CustomerMembershipStatus;
  /** Only memberships that cover today. */
  current?: boolean;
  search?: string;
}

export function useMembershipPlans(
  params: { active?: boolean } = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: membershipKeys.plans(params),
    queryFn: () => api.get<MembershipPlan[]>('/membership-plans', { query: { ...params } }),
    enabled: options.enabled ?? true,
  });
}

export function useCustomerMemberships(
  params: CustomerMembershipParams,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: membershipKeys.held(params),
    queryFn: () => api.list<CustomerMembership>('/customer-memberships', { query: { ...params } }),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

function useMembershipMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: membershipKeys.all }),
  });
}

export const useCreatePlan = () =>
  useMembershipMutation((input: PlanInput) => api.post<MembershipPlan>('/membership-plans', input));

export const useUpdatePlan = () =>
  useMembershipMutation(({ id, ...input }: Partial<PlanInput> & { id: string }) =>
    api.patch<MembershipPlan>(`/membership-plans/${id}`, input),
  );

export const useCancelMembership = () =>
  useMembershipMutation(({ id, reason }: { id: string; reason: string }) =>
    api.post<CustomerMembership>(`/customer-memberships/${id}/cancel`, { reason }),
  );
