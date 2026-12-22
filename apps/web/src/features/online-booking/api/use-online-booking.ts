'use client';

import type {
  AppointmentOnlineBooking,
  BookingDeposit,
  DepositMode,
  OnlineBookingCreated,
  OnlineBookingSettings,
  OnlineBookingView,
  PublicBusiness,
  PublicCatalogue,
  PublicSlot,
} from '@salon/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Online booking (Phase 9). Staff: the rules, deposits, the booking behind an
 * appointment. Public (no sign-in): the booking page, the client's private
 * link, and the test checkout.
 */
export const onlineBookingKeys = {
  settings: ['online-booking', 'settings'] as const,
  deposits: (filters: object) => ['online-booking', 'deposits', filters] as const,
  appointment: (id: string) => ['online-booking', 'appointment', id] as const,
  profile: (slug: string) => ['public-booking', slug] as const,
  catalogue: (slug: string, branchId: string) =>
    ['public-booking', slug, 'services', branchId] as const,
  slots: (slug: string, query: object) => ['public-booking', slug, 'slots', query] as const,
  booking: (token: string) => ['public-booking', 'booking', token] as const,
};

// -----------------------------------------------------------------------------
// Staff
// -----------------------------------------------------------------------------

export function useOnlineBookingSettings() {
  return useQuery({
    queryKey: onlineBookingKeys.settings,
    queryFn: () => api.get<OnlineBookingSettings>('/online-booking/settings'),
  });
}

export interface OnlineBookingSettingsInput {
  enabled?: boolean;
  leadTimeMinutes?: number;
  horizonDays?: number;
  cancellationHours?: number;
  allowStaffChoice?: boolean;
  depositMode?: DepositMode;
  depositValue?: string | null;
  depositHoldMinutes?: number;
  welcomeMessage?: string | null;
  policy?: string | null;
  serviceIds?: string[];
}

export function useUpdateOnlineBookingSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: OnlineBookingSettingsInput) =>
      api.put<OnlineBookingSettings>('/online-booking/settings', input),
    onSuccess: (saved) => queryClient.setQueryData(onlineBookingKeys.settings, saved),
  });
}

/** Paid deposits the till can still use for a client (empty without a client). */
export function useUsableDeposits(customerId: string | null, enabled = true) {
  return useQuery({
    queryKey: onlineBookingKeys.deposits({ customerId, usable: true }),
    queryFn: () =>
      api.get<BookingDeposit[]>('/online-booking/deposits', {
        query: { customerId: customerId!, usable: true, pageSize: 20 },
      }),
    enabled: Boolean(customerId) && enabled,
    // No access to deposits (sales.view): the till simply offers none.
    retry: false,
  });
}

export function useDeposits(filters: { search?: string; page?: number; status?: string }) {
  return useQuery({
    queryKey: onlineBookingKeys.deposits(filters),
    queryFn: () =>
      api.list<BookingDeposit>('/online-booking/deposits', {
        query: { pageSize: 25, ...filters },
      }),
  });
}

export function useRefundDeposit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reference }: { id: string; reference: string | null }) =>
      api.post<BookingDeposit>(`/online-booking/deposits/${id}/refund`, { reference }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['online-booking', 'deposits'] }),
  });
}

/** The online booking behind an appointment, or null when it was booked otherwise. */
export function useAppointmentOnlineBooking(appointmentId: string | null, enabled = true) {
  return useQuery({
    queryKey: onlineBookingKeys.appointment(appointmentId ?? ''),
    queryFn: () =>
      api.get<AppointmentOnlineBooking | null>(`/online-booking/appointments/${appointmentId}`),
    enabled: Boolean(appointmentId) && enabled,
  });
}

// -----------------------------------------------------------------------------
// Public (no sign-in)
// -----------------------------------------------------------------------------

const PUBLIC = { auth: false } as const;

export function usePublicBusiness(slug: string) {
  return useQuery({
    queryKey: onlineBookingKeys.profile(slug),
    queryFn: () => api.get<PublicBusiness>(`/public/booking/${slug}`, PUBLIC),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export function usePublicCatalogue(slug: string, branchId: string | null) {
  return useQuery({
    queryKey: onlineBookingKeys.catalogue(slug, branchId ?? ''),
    queryFn: () =>
      api.get<PublicCatalogue>(`/public/booking/${slug}/services`, {
        ...PUBLIC,
        query: { branchId: branchId! },
      }),
    enabled: Boolean(branchId),
    staleTime: 5 * 60_000,
  });
}

export interface SlotQuery {
  branchId: string;
  date: string;
  serviceIds: string[];
  employeeId?: string;
}

export function usePublicSlots(slug: string, query: SlotQuery | null) {
  return useQuery({
    queryKey: onlineBookingKeys.slots(slug, query ?? {}),
    queryFn: () =>
      api.get<PublicSlot[]>(`/public/booking/${slug}/availability`, {
        ...PUBLIC,
        query: { ...query! },
      }),
    enabled: Boolean(query && query.serviceIds.length),
    // Times go quickly: always ask again when the client comes back to the step.
    staleTime: 0,
  });
}

export interface PublicClientInput {
  fullName: string;
  phone: string;
  email?: string | null;
}

export interface PublicConsentInput {
  reminders: { sms: boolean; whatsapp: boolean; email: boolean };
  marketing: { sms: boolean; whatsapp: boolean; email: boolean };
}

export interface PublicBookingInput extends SlotQuery {
  startsAt: string;
  client: PublicClientInput;
  consent: PublicConsentInput;
  notes?: string | null;
  locale?: string;
  website?: string;
}

export function useCreatePublicBooking(slug: string) {
  return useMutation({
    mutationFn: (input: PublicBookingInput) =>
      api.post<OnlineBookingCreated>(`/public/booking/${slug}/bookings`, input, PUBLIC),
  });
}

export interface PublicWaitlistInput {
  branchId: string;
  serviceId: string;
  employeeId?: string;
  date: string;
  fromMinute?: number | null;
  toMinute?: number | null;
  client: PublicClientInput;
  consent: PublicConsentInput;
  locale?: string;
  website?: string;
}

export function useJoinPublicWaitlist(slug: string) {
  return useMutation({
    mutationFn: (input: PublicWaitlistInput) =>
      api.post<{ date: string; serviceName: string }>(
        `/public/booking/${slug}/waitlist`,
        input,
        PUBLIC,
      ),
  });
}

export function useBookingByToken(token: string | null) {
  return useQuery({
    queryKey: onlineBookingKeys.booking(token ?? ''),
    queryFn: () => api.post<OnlineBookingView>('/public/booking/manage', { token }, PUBLIC),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useCancelBookingByToken(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post<OnlineBookingView>('/public/booking/manage/cancel', { token }, PUBLIC),
    onSuccess: (view) => queryClient.setQueryData(onlineBookingKeys.booking(token), view),
  });
}

/** The pretend checkout's report to the API (test gateway, development only). */
export function useTestPaymentNotice() {
  return useMutation({
    mutationFn: (input: {
      orderId: string;
      amount: string;
      currency: string;
      outcome: 'PAID' | 'FAILED';
      signature: string;
    }) => api.post<{ received: true }>('/webhooks/payments/test', input, PUBLIC),
  });
}
