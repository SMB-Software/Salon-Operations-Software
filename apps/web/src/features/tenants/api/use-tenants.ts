'use client';

import type { BusinessSettings, OnboardingDefaults, TenantProfile } from '@salon/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

export const tenantKeys = {
  all: ['tenants'] as const,
  defaults: ['tenants', 'onboarding-defaults'] as const,
  current: ['tenants', 'current'] as const,
  settings: ['tenants', 'settings'] as const,
};

export interface OnboardTenantInput {
  business: {
    name: string;
    legalName?: string;
    slug?: string;
    countryCode: string;
    currencyCode: string;
    timezone: string;
    defaultLocale: string;
  };
  branch: { name: string; code: string; city?: string; phone?: string };
}

export function useOnboardingDefaults() {
  return useQuery({
    queryKey: tenantKeys.defaults,
    queryFn: () => api.get<OnboardingDefaults>('/tenants/onboarding-defaults'),
    staleTime: Infinity,
  });
}

export function useResendVerification() {
  return useMutation({
    mutationFn: () => api.post<void>('/auth/verify-email/resend'),
  });
}

export function useCreateTenant() {
  return useMutation({
    mutationFn: (input: OnboardTenantInput) => api.post<TenantProfile>('/tenants', input),
  });
}

export function useTenantProfile() {
  return useQuery({
    queryKey: tenantKeys.current,
    queryFn: () => api.get<TenantProfile>('/tenants/current'),
  });
}

export function useUpdateTenantProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Omit<TenantProfile, 'id' | 'slug' | 'status'>>) =>
      api.patch<TenantProfile>('/tenants/current', body),
    onSuccess: (profile) => queryClient.setQueryData(tenantKeys.current, profile),
  });
}

export function useBusinessSettings() {
  return useQuery({
    queryKey: tenantKeys.settings,
    queryFn: () => api.get<BusinessSettings>('/settings'),
  });
}

export function useUpdateBusinessSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Omit<BusinessSettings, 'updatedAt'>>) =>
      api.patch<BusinessSettings>('/settings', body),
    onSuccess: (settings) => queryClient.setQueryData(tenantKeys.settings, settings),
  });
}
