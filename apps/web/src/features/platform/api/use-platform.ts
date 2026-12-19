'use client';

import type { PlatformTenant, TenantStatus } from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

const keys = { list: (params: object) => ['platform', 'tenants', params] as const };

export function usePlatformTenants(params: { search?: string; page: number }) {
  return useQuery({
    queryKey: keys.list(params),
    queryFn: () =>
      api.list<PlatformTenant>('/platform/tenants', { query: { pageSize: 25, ...params } }),
    placeholderData: keepPreviousData,
  });
}

export function useSetTenantStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: TenantStatus; reason?: string }) =>
      status === 'SUSPENDED'
        ? api.post<PlatformTenant>(`/platform/tenants/${id}/suspend`, { reason })
        : api.post<PlatformTenant>(`/platform/tenants/${id}/reactivate`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['platform', 'tenants'] }),
  });
}
