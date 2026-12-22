'use client';

import {
  MESSAGE_CHANNEL_LABELS,
  MESSAGE_CHANNELS,
  type MessageChannel,
  type MessagePurpose,
  NOTIFICATION_STATUSES,
  type Notification,
  type NotificationStatus,
  SKIP_REASON_LABELS,
} from '@salon/shared';
import { Loader2, MessagesSquare, RotateCcw } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { errorMessage } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  type MessageFilters,
  useMessage,
  useMessages,
  useRetryMessage,
} from '../api/use-notifications';
import {
  ChannelLabel,
  eventLabel,
  MESSAGE_STATUS_LABELS,
  MessageStatusBadge,
} from './message-bits';

const isOneOf = <T extends string>(list: readonly T[], value: string | null): value is T =>
  value !== null && (list as readonly string[]).includes(value);

/**
 * Messages (Phase 8): every message to clients (confirmations, reminders,
 * campaigns) with what happened to it: sent, delivered, not sent and why, or
 * failed after several attempts (which can be sent again).
 */
export function MessagesPage() {
  const ctx = useFormatContext();
  const params = useSearchParams();
  const initialStatus = params.get('status');
  const [filters, setFilters] = useState<MessageFilters>({
    status: isOneOf(NOTIFICATION_STATUSES, initialStatus) ? initialStatus : undefined,
    campaignId: params.get('campaignId') ?? undefined,
    customerId: params.get('customerId') ?? undefined,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const messages = useMessages(filters);
  const rows = messages.data?.pages.flatMap((p) => p.items) ?? [];
  const set = (patch: Partial<MessageFilters>) => setFilters({ ...filters, ...patch });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messages"
        description="Confirmations, reminders and campaign messages to clients, and what happened to each."
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="messages-status">Status</Label>
          <NativeSelect
            id="messages-status"
            className="w-40"
            value={filters.status ?? ''}
            onChange={(e) => set({ status: (e.target.value || undefined) as NotificationStatus })}
          >
            <option value="">Any status</option>
            {NOTIFICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {MESSAGE_STATUS_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="messages-channel">Channel</Label>
          <NativeSelect
            id="messages-channel"
            className="w-36"
            value={filters.channel ?? ''}
            onChange={(e) => set({ channel: (e.target.value || undefined) as MessageChannel })}
          >
            <option value="">Any channel</option>
            {MESSAGE_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {MESSAGE_CHANNEL_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="messages-purpose">Kind</Label>
          <NativeSelect
            id="messages-purpose"
            className="w-44"
            value={filters.purpose ?? ''}
            onChange={(e) => set({ purpose: (e.target.value || undefined) as MessagePurpose })}
          >
            <option value="">Any kind</option>
            <option value="TRANSACTIONAL">Appointments</option>
            <option value="MARKETING">Campaigns</option>
          </NativeSelect>
        </div>
        {(filters.campaignId || filters.customerId) && (
          <Button
            variant="ghost"
            onClick={() => set({ campaignId: undefined, customerId: undefined })}
          >
            Clear {filters.campaignId ? 'campaign' : 'client'} filter
          </Button>
        )}
      </div>

      {messages.isError ? (
        <QueryError error={messages.error} onRetry={() => void messages.refetch()} />
      ) : !messages.data ? (
        <Skeleton className="h-64 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={MessagesSquare}
          title="No messages yet"
          description="Booking confirmations and reminders appear here once clients agree to receive them."
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead className="hidden md:table-cell">Message</TableHead>
                  <TableHead className="hidden sm:table-cell">Channel</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.id} className="cursor-pointer" onClick={() => setOpenId(m.id)}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(m.createdAt, ctx)}
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        className="text-left font-medium hover:underline"
                        onClick={() => setOpenId(m.id)}
                      >
                        {m.customer?.fullName ?? 'Deleted client'}
                      </button>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className="block text-sm">{eventLabel(m.event)}</span>
                      <span className="line-clamp-1 max-w-md text-xs text-muted-foreground">
                        {m.body}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <ChannelLabel channel={m.channel} />
                    </TableCell>
                    <TableCell>
                      <MessageStatusBadge status={m.status} />
                      {m.skipReason && (
                        <span className="block text-xs text-muted-foreground">
                          {SKIP_REASON_LABELS[m.skipReason]}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {messages.hasNextPage && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                disabled={messages.isFetchingNextPage}
                onClick={() => void messages.fetchNextPage()}
              >
                {messages.isFetchingNextPage && <Loader2 className="animate-spin" aria-hidden />}
                Load more
              </Button>
            </div>
          )}
        </>
      )}

      {openId && <MessageDialog id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function MessageDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const ctx = useFormatContext();
  const canResend = usePermission('notifications.manage');
  const message = useMessage(id);
  const retry = useRetryMessage();
  const m: Notification | undefined = message.data;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{m ? eventLabel(m.event) : 'Message'}</DialogTitle>
          <DialogDescription>
            {m
              ? `To ${m.customer?.fullName ?? 'a deleted client'}${m.recipient ? ` (${m.recipient})` : ''}`
              : ' '}
          </DialogDescription>
        </DialogHeader>
        {message.isError ? (
          <QueryError error={message.error} onRetry={() => void message.refetch()} />
        ) : !m ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <MessageStatusBadge status={m.status} />
              <ChannelLabel channel={m.channel} />
              <span className="text-muted-foreground">{m.locale}</span>
              {m.attempts > 1 && (
                <span className="text-muted-foreground">{m.attempts} attempts</span>
              )}
            </div>
            {m.skipReason && (
              <p className="text-muted-foreground">
                Not sent: {SKIP_REASON_LABELS[m.skipReason].toLowerCase()}.
              </p>
            )}
            {m.lastError && m.status !== 'SENT' && (
              <p className="rounded-md bg-destructive/10 p-2 text-destructive">{m.lastError}</p>
            )}
            {m.subject && <p className="font-medium">{m.subject}</p>}
            <p className="rounded-md bg-muted p-3 whitespace-pre-wrap">{m.body}</p>
            {m.deliveries && m.deliveries.length > 0 && (
              <div>
                <p className="mb-1 font-medium">History</p>
                <ol className="space-y-1 text-xs text-muted-foreground">
                  {m.deliveries.map((d) => (
                    <li key={d.id}>
                      {formatDateTime(d.occurredAt, ctx)} ·{' '}
                      {d.kind === 'ATTEMPT' ? 'Attempt' : 'Receipt'}:{' '}
                      {MESSAGE_STATUS_LABELS[d.status].toLowerCase()}
                      {d.error ? ` (${d.error})` : ''}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          {canResend && m?.status === 'FAILED' && (
            <Button
              variant="outline"
              disabled={retry.isPending}
              onClick={() =>
                retry.mutate(m.id, {
                  onSuccess: () => {
                    toast.success('Sending again');
                    onClose();
                  },
                  onError: (error) => toast.error(errorMessage(error)),
                })
              }
            >
              {retry.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw />}
              Send again
            </Button>
          )}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
