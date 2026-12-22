'use client';

import type {
  Campaign,
  CampaignStatus,
  CustomerSegment,
  MessageChannel,
  SegmentPreview,
  SegmentRules,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Marketing API (Phase 8): customer segments (saved rules, counted when used)
 * and campaigns to them. Messages go only to clients who agreed to marketing
 * on the campaign's channel.
 */
export const marketingKeys = {
  all: ['marketing'] as const,
  segments: (params: object) => ['marketing', 'segments', params] as const,
  reach: (id: string, channel: string) => ['marketing', 'reach', id, channel] as const,
  campaigns: (params: object) => ['marketing', 'campaigns', params] as const,
  campaign: (id: string) => ['marketing', 'campaign', id] as const,
};

export function useSegments(
  params: { includeArchived?: boolean; page?: number; pageSize?: number } = {},
) {
  return useQuery({
    queryKey: marketingKeys.segments(params),
    queryFn: () =>
      api.list<CustomerSegment>('/customer-segments', { query: { pageSize: 100, ...params } }),
    placeholderData: keepPreviousData,
  });
}

export function useSegmentReach(id: string | null, channel: MessageChannel) {
  return useQuery({
    queryKey: marketingKeys.reach(id ?? '', channel),
    queryFn: () =>
      api.get<SegmentPreview>(`/customer-segments/${id}/reach`, { query: { channel } }),
    enabled: Boolean(id),
  });
}

export function usePreviewSegment() {
  return useMutation({
    mutationFn: (input: { rules: SegmentRules; channel?: MessageChannel }) =>
      api.post<SegmentPreview>('/customer-segments/preview', input),
  });
}

export interface SegmentInput {
  name: string;
  description: string | null;
  rules: SegmentRules;
}

function useMarketingMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: marketingKeys.all }),
  });
}

export const useCreateSegment = () =>
  useMarketingMutation((input: SegmentInput) =>
    api.post<CustomerSegment>('/customer-segments', input),
  );

export const useUpdateSegment = () =>
  useMarketingMutation(
    ({ id, ...input }: Partial<SegmentInput> & { id: string; archived?: boolean }) =>
      api.patch<CustomerSegment>(`/customer-segments/${id}`, input),
  );

export function useCampaigns(params: { status?: CampaignStatus; page: number; pageSize: number }) {
  return useQuery({
    queryKey: marketingKeys.campaigns(params),
    queryFn: () => api.list<Campaign>('/campaigns', { query: { ...params } }),
    placeholderData: keepPreviousData,
    // Campaigns being sent update their counts as messages go out.
    refetchInterval: (query) =>
      query.state.data?.items.some((c) => c.status === 'SENDING') ? 5_000 : false,
  });
}

export function useCampaign(id: string | null) {
  return useQuery({
    queryKey: marketingKeys.campaign(id ?? ''),
    queryFn: () => api.get<Campaign>(`/campaigns/${id}`),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data?.status === 'SENDING' ? 5_000 : false),
  });
}

export interface CampaignInput {
  name: string;
  segmentId: string;
  channel: MessageChannel;
  subject: string | null;
  body: string;
}

export const useCreateCampaign = () =>
  useMarketingMutation((input: CampaignInput) => api.post<Campaign>('/campaigns', input));

export const useUpdateCampaign = () =>
  useMarketingMutation(({ id, ...input }: Partial<CampaignInput> & { id: string }) =>
    api.patch<Campaign>(`/campaigns/${id}`, input),
  );

export const useSendCampaign = () =>
  useMarketingMutation(({ id, scheduledAt }: { id: string; scheduledAt?: string }) =>
    api.post<Campaign>(`/campaigns/${id}/send`, scheduledAt ? { scheduledAt } : {}),
  );

export const useCancelCampaign = () =>
  useMarketingMutation((id: string) => api.post<Campaign>(`/campaigns/${id}/cancel`));
