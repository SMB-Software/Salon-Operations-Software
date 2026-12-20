'use client';

import type {
  CustomerPackage,
  CustomerPackageDetail,
  CustomerPackageStatus,
  ServicePackage,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Packages API (Phase 5). Packages are sold and redeemed at the till (the
 * sales API writes the client's package and its sessions); here the
 * catalogue is managed and clients' packages are read, extended or cancelled.
 */
export const packageKeys = {
  all: ['packages'] as const,
  catalogue: (params: object) => ['packages', 'catalogue', params] as const,
  held: (params: object) => ['packages', 'held', params] as const,
  heldOne: (id: string) => ['packages', 'held-one', id] as const,
};

export interface PackageInput {
  name: string;
  description?: string | null;
  price: string;
  validityDays?: number | null;
  isActive?: boolean;
  services: { serviceId: string; quantity: number }[];
}

export interface CustomerPackageParams {
  page?: number;
  pageSize?: number;
  customerId?: string;
  status?: CustomerPackageStatus;
  /** Only packages with sessions left that can be used today. */
  usable?: boolean;
  search?: string;
}

export function usePackages(
  params: { active?: boolean } = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: packageKeys.catalogue(params),
    queryFn: () => api.get<ServicePackage[]>('/packages', { query: { ...params } }),
    enabled: options.enabled ?? true,
  });
}

export function useCustomerPackages(
  params: CustomerPackageParams,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: packageKeys.held(params),
    queryFn: () => api.list<CustomerPackage>('/customer-packages', { query: { ...params } }),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

export function useCustomerPackage(id: string | null) {
  return useQuery({
    queryKey: packageKeys.heldOne(id ?? ''),
    queryFn: () => api.get<CustomerPackageDetail>(`/customer-packages/${id}`),
    enabled: Boolean(id),
  });
}

function usePackageMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: packageKeys.all }),
  });
}

export const useCreatePackage = () =>
  usePackageMutation((input: PackageInput) => api.post<ServicePackage>('/packages', input));

export const useUpdatePackage = () =>
  usePackageMutation(({ id, ...input }: Partial<PackageInput> & { id: string }) =>
    api.patch<ServicePackage>(`/packages/${id}`, input),
  );

export const useExtendPackage = () =>
  usePackageMutation(({ id, ...input }: { id: string; expiresOn: string | null; reason: string }) =>
    api.patch<CustomerPackage>(`/customer-packages/${id}/expiry`, input),
  );

export const useCancelPackage = () =>
  usePackageMutation(({ id, reason }: { id: string; reason: string }) =>
    api.post<CustomerPackage>(`/customer-packages/${id}/cancel`, { reason }),
  );
