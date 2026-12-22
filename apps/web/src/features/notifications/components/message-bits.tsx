import {
  MESSAGE_CHANNEL_LABELS,
  MESSAGE_EVENT_DEFINITIONS,
  type MessageChannel,
  type MessageEvent,
  type NotificationStatus,
} from '@salon/shared';
import { Mail, MessageCircle, MessageSquare } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const STATUS: Record<
  NotificationStatus,
  { label: string; variant: 'success' | 'info' | 'warning' | 'destructive' | 'muted' }
> = {
  PENDING: { label: 'Waiting', variant: 'info' },
  SENDING: { label: 'Sending', variant: 'info' },
  SENT: { label: 'Sent', variant: 'success' },
  DELIVERED: { label: 'Delivered', variant: 'success' },
  READ: { label: 'Read', variant: 'success' },
  FAILED: { label: 'Failed', variant: 'destructive' },
  SKIPPED: { label: 'Not sent', variant: 'muted' },
  CANCELLED: { label: 'Withdrawn', variant: 'muted' },
};

export const MESSAGE_STATUS_LABELS = Object.fromEntries(
  Object.entries(STATUS).map(([k, v]) => [k, v.label]),
) as Record<NotificationStatus, string>;

export function MessageStatusBadge({ status }: { status: NotificationStatus }) {
  const { label, variant } = STATUS[status];
  return <Badge variant={variant}>{label}</Badge>;
}

const CHANNEL_ICON = { SMS: MessageSquare, WHATSAPP: MessageCircle, EMAIL: Mail } as const;

export function ChannelLabel({ channel }: { channel: MessageChannel | null }) {
  if (!channel) return <span className="text-muted-foreground">—</span>;
  const Icon = CHANNEL_ICON[channel];
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      {MESSAGE_CHANNEL_LABELS[channel]}
    </span>
  );
}

/** "Booking confirmation", "Campaign"... */
export function eventLabel(event: string): string {
  if (event === 'campaign') return 'Campaign';
  return MESSAGE_EVENT_DEFINITIONS[event as MessageEvent]?.label ?? event;
}

/** Minutes after midnight ↔ "HH:MM" (quiet hours). */
export const minutesToTime = (m: number | null): string =>
  m === null
    ? ''
    : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const timeToMinutes = (t: string): number | null => {
  const match = /^(\d{2}):(\d{2})$/.exec(t);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
