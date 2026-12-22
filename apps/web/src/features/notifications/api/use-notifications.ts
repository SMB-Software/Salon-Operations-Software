'use client';

import type {
  MessageChannel,
  MessageEvent,
  MessagePurpose,
  Notification,
  NotificationSettings,
  NotificationStatus,
  NotificationTemplate,
  SmsLength,
  StaffInbox,
  SupportedLocale,
} from '@salon/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Client messages (Phase 8): settings, templates, the message log and the
 * staff inbox. Messages are sent by the worker: the log shows what happened.
 */
export const notificationKeys = {
  all: ['notifications'] as const,
  settings: ['notifications', 'settings'] as const,
  templates: (locale: string) => ['notifications', 'templates', locale] as const,
  log: (filters: object) => ['notifications', 'log', filters] as const,
  one: (id: string) => ['notifications', 'one', id] as const,
  inbox: ['notifications', 'inbox'] as const,
};

export function useNotificationSettings(enabled = true) {
  return useQuery({
    queryKey: notificationKeys.settings,
    queryFn: () => api.get<NotificationSettings>('/notification-settings'),
    enabled,
  });
}

export interface NotificationSettingsInput {
  channels?: Record<MessageChannel, boolean>;
  channelOrder?: MessageChannel[];
  confirmations?: boolean;
  reschedules?: boolean;
  cancellations?: boolean;
  reminders?: boolean;
  reminderHoursBefore?: number;
  expiryNotices?: boolean;
  quietHoursStart?: number | null;
  quietHoursEnd?: number | null;
}

export function useUpdateNotificationSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NotificationSettingsInput) =>
      api.put<NotificationSettings>('/notification-settings', input),
    onSuccess: (saved) => queryClient.setQueryData(notificationKeys.settings, saved),
  });
}

export function useTemplates(locale: SupportedLocale) {
  return useQuery({
    queryKey: notificationKeys.templates(locale),
    queryFn: () =>
      api.get<NotificationTemplate[]>('/notification-templates', { query: { locale } }),
  });
}

export interface TemplateKey {
  event: MessageEvent;
  channel: MessageChannel;
  locale: SupportedLocale;
}

export interface TemplatePreview {
  subject: string | null;
  body: string;
  sms: SmsLength | null;
  unknownPlaceholders: string[];
}

export function usePreviewTemplate() {
  return useMutation({
    mutationFn: (input: TemplateKey & { subject: string | null; body: string }) =>
      api.post<TemplatePreview>('/notification-templates/preview', input),
  });
}

const templatePath = ({ event, channel, locale }: TemplateKey) =>
  `/notification-templates/${event}/${channel}/${locale}`;

export function useSaveTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      subject,
      body,
      whatsappTemplateName,
      ...key
    }: TemplateKey & {
      subject: string | null;
      body: string;
      whatsappTemplateName: string | null;
    }) => api.put<NotificationTemplate>(templatePath(key), { subject, body, whatsappTemplateName }),
    onSuccess: (_saved, { locale }) =>
      queryClient.invalidateQueries({ queryKey: notificationKeys.templates(locale) }),
  });
}

export function useResetTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (key: TemplateKey) => {
      await api.delete(templatePath(key));
    },
    onSuccess: (_saved, { locale }) =>
      queryClient.invalidateQueries({ queryKey: notificationKeys.templates(locale) }),
  });
}

export interface MessageFilters {
  status?: NotificationStatus;
  channel?: MessageChannel;
  purpose?: MessagePurpose;
  customerId?: string;
  appointmentId?: string;
  campaignId?: string;
}

export function useMessages(filters: MessageFilters) {
  return useInfiniteQuery({
    queryKey: notificationKeys.log(filters),
    queryFn: ({ pageParam }) =>
      api.cursor<Notification>('/notifications', {
        query: { limit: 50, cursor: pageParam, ...filters },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
}

export function useMessage(id: string | null) {
  return useQuery({
    queryKey: notificationKeys.one(id ?? ''),
    queryFn: () => api.get<Notification>(`/notifications/${id}`),
    enabled: Boolean(id),
  });
}

export function useRetryMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Notification>(`/notifications/${id}/retry`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

/** The staff inbox; refreshed every minute while the app is open. */
export function useInbox(enabled = true) {
  return useQuery({
    queryKey: notificationKeys.inbox,
    queryFn: () => api.get<StaffInbox>('/inbox'),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[] | 'all') =>
      ids === 'all'
        ? api.post<{ unread: number }>('/inbox/read-all')
        : api.post<{ unread: number }>('/inbox/read', { ids }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.inbox }),
  });
}

/** The unsubscribe link of a marketing email (public: no session needed). */
export function useUnsubscribe() {
  return useMutation({
    mutationFn: (token: string) =>
      api.post<{ channel: MessageChannel }>('/messaging/unsubscribe', { token }, { auth: false }),
  });
}
