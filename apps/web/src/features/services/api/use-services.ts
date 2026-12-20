'use client';

import type { Resource, ResourceType, Service, ServiceCategory } from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

export const serviceKeys = {
  all: ['services'] as const,
  list: (params: object) => ['services', 'list', params] as const,
  bookable: (branchId: string) => ['services', 'bookable', branchId] as const,
  categories: ['service-categories'] as const,
  resources: (branchId?: string) => ['resources', branchId ?? 'all'] as const,
};

export interface ServiceInput {
  name: string;
  description?: string | null;
  categoryId?: string | null;
  durationMinutes: number;
  price: string;
  isActive?: boolean;
  branchPrices?: { branchId: string; price: string; durationMinutes?: number | null }[];
  addonServiceIds?: string[];
  resourceIds?: string[];
}

export function useServices(
  params: { search?: string; categoryId?: string; status?: 'active' | 'inactive' | 'all' } = {},
) {
  return useQuery({
    queryKey: serviceKeys.list(params),
    queryFn: () =>
      api.list<Service>('/services', {
        query: { pageSize: 100, sort: 'sortOrder', order: 'asc', ...params },
      }),
    placeholderData: keepPreviousData,
  });
}

/** Active services with the branch's own price and duration applied. */
export function useBookableServices(branchId: string | null) {
  return useQuery({
    queryKey: serviceKeys.bookable(branchId ?? ''),
    queryFn: () => api.get<Service[]>(`/services/bookable/${branchId}`),
    enabled: Boolean(branchId),
    staleTime: 60_000,
  });
}

export function useServiceCategories() {
  return useQuery({
    queryKey: serviceKeys.categories,
    queryFn: () => api.get<ServiceCategory[]>('/service-categories'),
  });
}

export function useResources(branchId?: string) {
  return useQuery({
    queryKey: serviceKeys.resources(branchId),
    queryFn: () => api.get<Resource[]>('/resources', { query: { branchId } }),
  });
}

function useCatalogueMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: serviceKeys.all });
      await queryClient.invalidateQueries({ queryKey: serviceKeys.categories });
      await queryClient.invalidateQueries({ queryKey: ['resources'] });
    },
  });
}

export const useCreateService = () =>
  useCatalogueMutation((input: ServiceInput) => api.post<Service>('/services', input));
export const useUpdateService = () =>
  useCatalogueMutation(({ id, ...input }: Partial<ServiceInput> & { id: string }) =>
    api.patch<Service>(`/services/${id}`, input),
  );
export const useDeleteService = () =>
  useCatalogueMutation((id: string) => api.delete(`/services/${id}`));

export const useCreateCategory = () =>
  useCatalogueMutation((input: { name: string }) =>
    api.post<ServiceCategory>('/service-categories', input),
  );
export const useUpdateCategory = () =>
  useCatalogueMutation(({ id, ...input }: { id: string; name: string }) =>
    api.patch<ServiceCategory>(`/service-categories/${id}`, input),
  );
export const useDeleteCategory = () =>
  useCatalogueMutation((id: string) => api.delete(`/service-categories/${id}`));

export interface ResourceInput {
  branchId: string;
  name: string;
  type: ResourceType;
}
export const useCreateResource = () =>
  useCatalogueMutation((input: ResourceInput) => api.post<Resource>('/resources', input));
export const useUpdateResource = () =>
  useCatalogueMutation(
    ({ id, ...input }: { id: string; name?: string; type?: ResourceType; isActive?: boolean }) =>
      api.patch<Resource>(`/resources/${id}`, input),
  );
export const useDeleteResource = () =>
  useCatalogueMutation((id: string) => api.delete(`/resources/${id}`));
