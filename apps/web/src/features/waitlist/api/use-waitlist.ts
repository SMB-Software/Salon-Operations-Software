'use client';

import type { WaitlistEntry, WaitlistStatus } from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/** The waitlist (Phase 9): clients waiting for a time on a full day. */
export const waitlistKeys = {
  all: ['waitlist'] as const,
  list: (filters: object) => ['waitlist', 'list', filters] as const,
};

export interface WaitlistFilters {
  branchId?: string;
  date?: string;
  status?: WaitlistStatus[];
  page?: number;
}

export function useWaitlist(filters: WaitlistFilters) {
  return useQuery({
    queryKey: waitlistKeys.list(filters),
    queryFn: () =>
      api.list<WaitlistEntry>('/waitlist', {
        query: { pageSize: 50, order: 'asc', ...filters },
      }),
    placeholderData: keepPreviousData,
  });
}

export interface WaitlistInput {
  branchId: string;
  customerId: string;
  serviceId: string;
  employeeId?: string | null;
  date: string;
  fromMinute?: number | null;
  toMinute?: number | null;
  notes?: string | null;
}

export function useAddToWaitlist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: WaitlistInput) => api.post<WaitlistEntry>('/waitlist', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: waitlistKeys.all }),
  });
}

export function useRemoveFromWaitlist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<WaitlistEntry>(`/waitlist/${id}/cancel`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: waitlistKeys.all }),
  });
}
