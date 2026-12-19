'use client';

import type {
  AcceptInvitePreview,
  AcceptInviteResponse,
  AcceptedResponse,
  AuthTokenResponse,
  MeResponse,
} from '@salon/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import { useStartSession } from '@/lib/session';
import { useSessionStore } from '@/stores/session-store';

export function useSignIn() {
  const start = useStartSession();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api.post<AuthTokenResponse>('/auth/sign-in', body, { auth: false }),
    onSuccess: start,
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const clear = useSessionStore((s) => s.clear);
  return useMutation({
    mutationFn: (everywhere: boolean = false) =>
      api.post<void>('/auth/sign-out', { everywhere }, { auth: false }),
    // Sign out locally even if the server call fails (e.g. offline).
    onSettled: () => {
      queryClient.clear();
      clear();
    },
  });
}

export function useSignUp() {
  return useMutation({
    mutationFn: (body: { email: string }) =>
      api.post<AcceptedResponse>('/auth/sign-up', body, { auth: false }),
  });
}

export function useCompleteSignUp() {
  const start = useStartSession();
  return useMutation({
    mutationFn: (body: { token: string; fullName: string; password: string }) =>
      api.post<AuthTokenResponse>('/auth/sign-up/complete', body, { auth: false }),
    onSuccess: start,
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (body: { email: string }) =>
      api.post<AcceptedResponse>('/auth/forgot-password', body, { auth: false }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (body: { token: string; password: string }) =>
      api.post<void>('/auth/reset-password', body, { auth: false }),
  });
}

export function useVerifyEmail() {
  return useMutation({
    mutationFn: (token: string) => api.post<void>('/auth/verify-email', { token }, { auth: false }),
  });
}

export function useResendVerification() {
  return useMutation({
    mutationFn: () => api.post<AcceptedResponse>('/auth/verify-email/resend'),
  });
}

export function useInvitePreview(token: string | null) {
  return useQuery({
    queryKey: ['auth', 'invite-preview', token],
    queryFn: () =>
      api.post<AcceptInvitePreview>('/auth/accept-invite/preview', { token }, { auth: false }),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useAcceptInvite() {
  const start = useStartSession();
  return useMutation({
    mutationFn: (body: { token: string; password?: string; fullName?: string }) =>
      api.post<AcceptInviteResponse>('/auth/accept-invite', body, { auth: false }),
    onSuccess: (res) => {
      if (res.auth) start(res.auth);
    },
  });
}

export function useUpdateProfile() {
  const setMe = useSessionStore((s) => s.setMe);
  return useMutation({
    mutationFn: (body: {
      fullName?: string;
      phone?: string | null;
      preferredLocale?: string | null;
    }) => api.patch<MeResponse>('/auth/me', body),
    onSuccess: setMe,
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { currentPassword: string; newPassword: string }) =>
      api.post<void>('/auth/change-password', body),
  });
}
