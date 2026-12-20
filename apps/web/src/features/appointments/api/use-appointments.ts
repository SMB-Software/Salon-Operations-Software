'use client';

import type {
  Appointment,
  AppointmentSource,
  AppointmentStatus,
  AppointmentStatusChange,
  AvailabilitySlot,
  CalendarResponse,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

export const appointmentKeys = {
  all: ['appointments'] as const,
  calendar: (params: object) => ['appointments', 'calendar', params] as const,
  detail: (id: string) => ['appointments', 'detail', id] as const,
  history: (id: string) => ['appointments', 'history', id] as const,
  availability: (params: object) => ['appointments', 'availability', params] as const,
};

export interface BookingItem {
  serviceId: string;
  employeeId: string;
  resourceId?: string | null;
  startsAt: string;
}

export interface BookingInput {
  branchId: string;
  source?: AppointmentSource;
  customerId?: string | null;
  guestName?: string | null;
  notes?: string | null;
  items: BookingItem[];
  allowOutsideAvailability?: boolean;
}

/** One branch's calendar feed; shared by the calendar and the dashboard (several branches). */
export function calendarQuery(params: { branchId: string | null; from: string; to: string }) {
  return {
    queryKey: appointmentKeys.calendar(params),
    queryFn: () => api.get<CalendarResponse>('/appointments/calendar', { query: params }),
    enabled: Boolean(params.branchId),
    // Someone else may book at the same front desk: keep the screen fresh.
    refetchInterval: 60_000,
  };
}

export function useCalendar(params: { branchId: string | null; from: string; to: string }) {
  return useQuery({ ...calendarQuery(params), placeholderData: keepPreviousData });
}

export function useAppointment(id: string | null) {
  return useQuery({
    queryKey: appointmentKeys.detail(id ?? ''),
    queryFn: () => api.get<Appointment>(`/appointments/${id}`),
    enabled: Boolean(id),
  });
}

export function useAppointmentHistory(id: string | null) {
  return useQuery({
    queryKey: appointmentKeys.history(id ?? ''),
    queryFn: () => api.get<AppointmentStatusChange[]>(`/appointments/${id}/history`),
    enabled: Boolean(id),
  });
}

export function useAvailability(
  params: {
    branchId: string;
    date: string;
    items: { serviceId: string; employeeId?: string | null }[];
  } | null,
) {
  return useQuery({
    queryKey: appointmentKeys.availability(params ?? {}),
    queryFn: () => api.post<AvailabilitySlot[]>('/appointments/availability', params),
    enabled: Boolean(params && params.items.length > 0),
  });
}

function useAppointmentMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Visit stats on client profiles depend on appointments too.
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['customers', 'stats'] });
    },
  });
}

export const useBookAppointment = () =>
  useAppointmentMutation((input: BookingInput) => api.post<Appointment>('/appointments', input));

export const useUpdateAppointment = () =>
  useAppointmentMutation(
    ({
      id,
      ...input
    }: {
      id: string;
      expectedUpdatedAt: string;
      customerId?: string | null;
      guestName?: string | null;
      notes?: string | null;
      items?: BookingItem[];
    }) => api.patch<Appointment>(`/appointments/${id}`, input),
  );

export const useRescheduleAppointment = () =>
  useAppointmentMutation(
    ({
      id,
      ...input
    }: {
      id: string;
      expectedUpdatedAt: string;
      startsAt: string;
      lineId?: string;
      employeeId?: string;
      allowOutsideAvailability?: boolean;
    }) => api.post<Appointment>(`/appointments/${id}/reschedule`, input),
  );

const STATUS_PATH: Partial<Record<AppointmentStatus, string>> = {
  CONFIRMED: 'confirm',
  CHECKED_IN: 'check-in',
  IN_SERVICE: 'start',
  COMPLETED: 'complete',
  CANCELLED: 'cancel',
  NO_SHOW: 'no-show',
};

export const useSetAppointmentStatus = () =>
  useAppointmentMutation(
    ({ id, status, reason }: { id: string; status: AppointmentStatus; reason?: string | null }) =>
      api.post<Appointment>(
        `/appointments/${id}/${STATUS_PATH[status]}`,
        status === 'CANCELLED' ? { reason: reason ?? null } : undefined,
      ),
  );
