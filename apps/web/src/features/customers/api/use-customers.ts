'use client';

import type {
  Appointment,
  Customer,
  CustomerNote,
  CustomerVisitStats,
  Gender,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

export const customerKeys = {
  all: ['customers'] as const,
  list: (params: object) => ['customers', 'list', params] as const,
  detail: (id: string) => ['customers', 'detail', id] as const,
  notes: (id: string) => ['customers', 'notes', id] as const,
  stats: (id: string) => ['customers', 'stats', id] as const,
  appointments: (id: string) => ['appointments', 'list', { customerId: id }] as const,
};

export interface CustomerInput {
  fullName: string;
  phone?: string | null;
  email?: string | null;
  gender?: Gender | null;
  dateOfBirth?: string | null;
  addressLine1?: string | null;
  city?: string | null;
  allergies?: string | null;
  /** Marketing consent per channel. */
  consent?: { sms: boolean; whatsapp: boolean; email: boolean };
  /** Appointment messages (confirmations, reminders): a separate consent. */
  reminders?: { sms: boolean; whatsapp: boolean; email: boolean };
  /** Language of the client's messages; null = the business default. */
  preferredLocale?: string | null;
}

export function useCustomers(
  params: { search?: string; page?: number; pageSize?: number } = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: customerKeys.list(params),
    enabled: options.enabled ?? true,
    queryFn: () =>
      api.list<Customer>('/customers', {
        query: { pageSize: 25, sort: 'fullName', order: 'asc', ...params },
      }),
    placeholderData: keepPreviousData,
  });
}

export function useCustomer(id: string) {
  return useQuery({
    queryKey: customerKeys.detail(id),
    queryFn: () => api.get<Customer>(`/customers/${id}`),
  });
}

export function useCustomerNotes(id: string) {
  return useQuery({
    queryKey: customerKeys.notes(id),
    queryFn: () => api.get<CustomerNote[]>(`/customers/${id}/notes`),
  });
}

export function useVisitStats(id: string) {
  return useQuery({
    queryKey: customerKeys.stats(id),
    queryFn: () => api.get<CustomerVisitStats>(`/customers/${id}/visit-stats`),
  });
}

/** The client's appointments, newest first (needs appointments.view). */
export function useCustomerAppointments(id: string, enabled: boolean) {
  return useQuery({
    queryKey: customerKeys.appointments(id),
    queryFn: () =>
      api.list<Appointment>('/appointments', {
        query: { customerId: id, sort: 'startsAt', order: 'desc', pageSize: 50 },
      }),
    enabled,
  });
}

function useCustomerMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

export const useCreateCustomer = () =>
  useCustomerMutation((input: CustomerInput) => api.post<Customer>('/customers', input));
export const useUpdateCustomer = () =>
  useCustomerMutation(({ id, ...input }: Partial<CustomerInput> & { id: string }) =>
    api.patch<Customer>(`/customers/${id}`, input),
  );
export const useDeleteCustomer = () =>
  useCustomerMutation((id: string) => api.delete(`/customers/${id}`));
/** Folds `sourceId` into `targetId`; the source disappears. */
export const useMergeCustomer = () =>
  useCustomerMutation(({ targetId, sourceId }: { targetId: string; sourceId: string }) =>
    api.post<Customer>(`/customers/${targetId}/merge`, { sourceId }),
  );

export const useAddNote = () =>
  useCustomerMutation(
    ({ customerId, ...input }: { customerId: string; body: string; pinned?: boolean }) =>
      api.post<CustomerNote>(`/customers/${customerId}/notes`, input),
  );
export const useUpdateNote = () =>
  useCustomerMutation(
    ({
      customerId,
      noteId,
      ...input
    }: {
      customerId: string;
      noteId: string;
      pinned?: boolean;
      body?: string;
    }) => api.patch<CustomerNote>(`/customers/${customerId}/notes/${noteId}`, input),
  );
export const useDeleteNote = () =>
  useCustomerMutation(({ customerId, noteId }: { customerId: string; noteId: string }) =>
    api.delete(`/customers/${customerId}/notes/${noteId}`),
  );
