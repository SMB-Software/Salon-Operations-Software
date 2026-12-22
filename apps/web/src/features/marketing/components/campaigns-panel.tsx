'use client';

import {
  type Campaign,
  CAMPAIGN_STATUSES,
  CAMPAIGN_VARIABLES,
  type CampaignStatus,
  MESSAGE_CHANNEL_LABELS,
  MESSAGE_CHANNELS,
  type MessageChannel,
  smsLength,
  unknownPlaceholders,
} from '@salon/shared';
import { Ban, Loader2, Megaphone, Pencil, Plus, Send } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
import { Textarea } from '@/components/ui/textarea';
import { Pager } from '@/features/inventory/components/inventory-bits';
import { useNotificationSettings } from '@/features/notifications/api/use-notifications';
import { errorMessage } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import {
  type CampaignInput,
  useCampaign,
  useCampaigns,
  useCancelCampaign,
  useCreateCampaign,
  useSegmentReach,
  useSegments,
  useSendCampaign,
  useUpdateCampaign,
} from '../api/use-marketing';

const STATUS: Record<
  CampaignStatus,
  { label: string; variant: 'muted' | 'info' | 'success' | 'warning' }
> = {
  DRAFT: { label: 'Draft', variant: 'muted' },
  SCHEDULED: { label: 'Scheduled', variant: 'info' },
  SENDING: { label: 'Sending', variant: 'warning' },
  SENT: { label: 'Sent', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'muted' },
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  return <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>;
}

/** Campaigns: one message to a segment on one channel, now or at a set time. */
export function CampaignsPanel({
  canManage,
  openId,
  onOpen,
}: {
  canManage: boolean;
  /** The campaign shown in the dialog (from `?campaign=` or a click). */
  openId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const ctx = useFormatContext();
  const [status, setStatus] = useState<CampaignStatus | ''>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const campaigns = useCampaigns({ status: status || undefined, page, pageSize: 25 });

  const newButton = canManage && (
    <Button onClick={() => setCreating(true)}>
      <Plus aria-hidden />
      New campaign
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="campaign-status">Status</Label>
          <NativeSelect
            id="campaign-status"
            className="w-40"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as CampaignStatus | '');
              setPage(1);
            }}
          >
            <option value="">Any status</option>
            {CAMPAIGN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS[s].label}
              </option>
            ))}
          </NativeSelect>
        </div>
        {newButton}
      </div>
      {campaigns.isError ? (
        <QueryError error={campaigns.error} onRetry={() => void campaigns.refetch()} />
      ) : !campaigns.data ? (
        <Skeleton className="h-48 w-full" />
      ) : campaigns.data.items.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No campaigns yet"
          description="Send an offer or news to a segment of clients who agreed to marketing."
          action={newButton || undefined}
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campaign</TableHead>
                  <TableHead className="hidden md:table-cell">Segment</TableHead>
                  <TableHead className="hidden sm:table-cell">Channel</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Sent</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.data.items.map((c) => (
                  <TableRow key={c.id} className="cursor-pointer" onClick={() => onOpen(c.id)}>
                    <TableCell>
                      <button
                        type="button"
                        className="text-left font-medium hover:underline"
                        onClick={() => onOpen(c.id)}
                      >
                        {c.name}
                      </button>
                      <span className="block text-xs text-muted-foreground">
                        {c.status === 'SCHEDULED' && c.scheduledAt
                          ? `Goes out ${formatDateTime(c.scheduledAt, ctx)}`
                          : c.completedAt
                            ? `Sent ${formatDateTime(c.completedAt, ctx)}`
                            : `Created ${formatDateTime(c.createdAt, ctx)}`}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {c.segment.name}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {MESSAGE_CHANNEL_LABELS[c.channel]}
                    </TableCell>
                    <TableCell>
                      <CampaignStatusBadge status={c.status} />
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">
                      {c.stats.recipients
                        ? `${c.stats.sent + c.stats.delivered} / ${c.stats.recipients}`
                        : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pager meta={campaigns.data.meta} page={page} onPage={setPage} />
        </>
      )}
      {creating && (
        <CampaignEditor
          campaign={null}
          onClose={() => setCreating(false)}
          onSaved={(c) => {
            setCreating(false);
            onOpen(c.id);
          }}
        />
      )}
      {openId && (
        <CampaignDialog
          key={openId}
          id={openId}
          canManage={canManage}
          onClose={() => onOpen(null)}
        />
      )}
    </div>
  );
}

function CampaignDialog({
  id,
  canManage,
  onClose,
}: {
  id: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const ctx = useFormatContext();
  const campaign = useCampaign(id);
  const send = useSendCampaign();
  const cancel = useCancelCampaign();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState<'send' | 'cancel' | null>(null);
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState('');
  const c = campaign.data;
  const reach = useSegmentReach(
    c && (c.status === 'DRAFT' || c.status === 'SCHEDULED') ? c.segment.id : null,
    c?.channel ?? 'SMS',
  );
  const open = c && (c.status === 'DRAFT' || c.status === 'SCHEDULED');

  if (editing && c) {
    return (
      <CampaignEditor
        campaign={c}
        onClose={() => setEditing(false)}
        onSaved={() => setEditing(false)}
      />
    );
  }

  const doSend = () => {
    if (!c) return;
    const scheduledAt = later && when ? new Date(when).toISOString() : undefined;
    send.mutate(
      { id: c.id, scheduledAt },
      {
        onSuccess: (saved) =>
          toast.success(
            saved.status === 'SCHEDULED' ? 'Campaign scheduled' : 'Campaign is going out',
          ),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{c?.name ?? 'Campaign'}</DialogTitle>
          <DialogDescription>
            {c ? `${MESSAGE_CHANNEL_LABELS[c.channel]} to “${c.segment.name}”` : ' '}
          </DialogDescription>
        </DialogHeader>
        {campaign.isError ? (
          <QueryError error={campaign.error} onRetry={() => void campaign.refetch()} />
        ) : !c ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <CampaignStatusBadge status={c.status} />
              {c.scheduledAt && c.status === 'SCHEDULED' && (
                <span className="text-muted-foreground">{formatDateTime(c.scheduledAt, ctx)}</span>
              )}
            </div>
            {c.subject && <p className="font-medium">{c.subject}</p>}
            <p className="rounded-md bg-muted p-3 whitespace-pre-wrap">{c.body}</p>
            {open ? (
              <p className="text-muted-foreground">
                {reach.data
                  ? `${reach.data.reachable} of ${reach.data.matching} clients in this segment can get it now (agreed to ${MESSAGE_CHANNEL_LABELS[c.channel]} marketing, with a ${c.channel === 'EMAIL' ? 'email address' : 'mobile number'}).`
                  : 'Counting who can get it…'}{' '}
                {c.channel !== 'EMAIL'
                  ? 'Each message ends with “Reply STOP to opt out.”'
                  : 'Each email ends with an unsubscribe link.'}
              </p>
            ) : (
              <dl className="grid grid-cols-3 gap-2 text-center">
                {(
                  [
                    ['Planned', c.stats.recipients],
                    ['Sent', c.stats.sent + c.stats.delivered],
                    ['Delivered', c.stats.delivered],
                    ['Waiting', c.stats.pending],
                    ['Failed', c.stats.failed],
                    ['Not sent', c.stats.skipped + c.stats.cancelled],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="rounded-md border p-2">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="text-lg font-semibold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {!open && c.stats.recipients > 0 && (
              <Link
                href={`/messages?campaignId=${c.id}`}
                className="inline-block text-sm font-medium underline underline-offset-4"
              >
                See each message
              </Link>
            )}
            {canManage && open && (
              <div className="space-y-2 rounded-md border p-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="campaign-later"
                    checked={later}
                    onCheckedChange={(v) => setLater(v === true)}
                  />
                  <Label htmlFor="campaign-later" className="font-normal">
                    Send later
                  </Label>
                </div>
                {later && (
                  <Input
                    type="datetime-local"
                    aria-label="Send at"
                    value={when}
                    onChange={(e) => setWhen(e.target.value)}
                  />
                )}
              </div>
            )}
          </div>
        )}
        <DialogFooter className="gap-2">
          {canManage && c && c.status !== 'SENT' && c.status !== 'CANCELLED' && (
            <Button
              variant="outline"
              disabled={cancel.isPending}
              onClick={() => setConfirming('cancel')}
            >
              <Ban aria-hidden />
              {c.status === 'SENDING' ? 'Stop' : 'Cancel campaign'}
            </Button>
          )}
          {canManage && open && (
            <>
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil aria-hidden />
                Edit
              </Button>
              <Button
                disabled={send.isPending || (later && !when)}
                onClick={() => setConfirming('send')}
              >
                {send.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Send />}
                {later ? 'Schedule' : 'Send now'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
      <ConfirmDialog
        open={confirming === 'send'}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={later ? 'Schedule this campaign?' : 'Send this campaign now?'}
        description={
          reach.data
            ? `It goes to ${reach.data.reachable} clients. Sent messages cannot be called back.`
            : 'Sent messages cannot be called back.'
        }
        confirmLabel={later ? 'Schedule' : 'Send'}
        onConfirm={() => {
          setConfirming(null);
          doSend();
        }}
      />
      <ConfirmDialog
        open={confirming === 'cancel'}
        onOpenChange={(o) => !o && setConfirming(null)}
        title="Cancel this campaign?"
        description="Messages not sent yet are withdrawn. Messages already sent stay sent."
        confirmLabel="Cancel campaign"
        destructive
        onConfirm={() => {
          setConfirming(null);
          if (c)
            cancel.mutate(c.id, {
              onSuccess: () => toast.success('Campaign cancelled'),
              onError: (error) => toast.error(errorMessage(error)),
            });
        }}
      />
    </Dialog>
  );
}

function CampaignEditor({
  campaign,
  onClose,
  onSaved,
}: {
  campaign: Campaign | null;
  onClose: () => void;
  onSaved: (campaign: Campaign) => void;
}) {
  const segments = useSegments();
  const settings = useNotificationSettings();
  const create = useCreateCampaign();
  const update = useUpdateCampaign();
  const [form, setForm] = useState<CampaignInput>({
    name: campaign?.name ?? '',
    segmentId: campaign?.segment.id ?? '',
    channel: campaign?.channel ?? 'SMS',
    subject: campaign?.subject ?? '',
    body: campaign?.body ?? '',
  });
  const [failure, setFailure] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;
  const isEmail = form.channel === 'EMAIL';
  const unknown = unknownPlaceholders(
    `${isEmail ? (form.subject ?? '') : ''} ${form.body}`,
    CAMPAIGN_VARIABLES,
  );
  const sms = !isEmail ? smsLength(`${form.body}\nReply STOP to opt out.`) : null;
  const usable = (c: MessageChannel) =>
    !settings.data || (settings.data.channels[c] && settings.data.availableChannels.includes(c));
  const valid =
    form.name.trim() &&
    form.segmentId &&
    form.body.trim() &&
    (!isEmail || form.subject?.trim()) &&
    unknown.length === 0;

  const submit = () => {
    setFailure(null);
    const input: CampaignInput = {
      ...form,
      name: form.name.trim(),
      subject: isEmail ? form.subject?.trim() || null : null,
      body: form.body.trim(),
    };
    const options = {
      onSuccess: (saved: Campaign) => {
        toast.success(
          campaign ? 'Campaign saved' : 'Draft saved. Check who it reaches, then send.',
        );
        onSaved(saved);
      },
      onError: (error: Error) => setFailure(errorMessage(error)),
    };
    if (campaign) update.mutate({ id: campaign.id, ...input }, options);
    else create.mutate(input, options);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{campaign ? 'Edit campaign' : 'New campaign'}</DialogTitle>
          <DialogDescription>
            Saved as a draft: you see who it reaches before it goes out.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <FormField id="campaign-name" label="Name (for you)">
            <Input
              value={form.name}
              maxLength={150}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="campaign-segment" label="To">
              <NativeSelect
                value={form.segmentId}
                onChange={(e) => setForm({ ...form, segmentId: e.target.value })}
              >
                <option value="">Choose a segment</option>
                {segments.data?.items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="campaign-channel" label="Channel">
              <NativeSelect
                value={form.channel}
                onChange={(e) => setForm({ ...form, channel: e.target.value as MessageChannel })}
              >
                {MESSAGE_CHANNELS.map((c) => (
                  <option key={c} value={c} disabled={!usable(c)}>
                    {MESSAGE_CHANNEL_LABELS[c]}
                    {usable(c) ? '' : ' (off)'}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          {isEmail && (
            <FormField id="campaign-subject" label="Subject">
              <Input
                value={form.subject ?? ''}
                maxLength={150}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
            </FormField>
          )}
          <FormField
            id="campaign-body"
            label="Message"
            error={
              unknown.length
                ? `Unknown placeholders: ${unknown.map((p) => `{{${p}}}`).join(', ')}`
                : undefined
            }
            hint={
              <>
                You can use {CAMPAIGN_VARIABLES.map((v) => `{{${v}}}`).join(', ')}.
                {sms &&
                  ` About ${sms.segments} SMS ${sms.segments === 1 ? 'part' : 'parts'} per client with the opt-out line.`}
              </>
            }
          >
            <Textarea
              rows={isEmail ? 8 : 4}
              value={form.body}
              maxLength={1600}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          </FormField>
        </div>
        {failure && <FormAlert>{failure}</FormAlert>}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid || pending} onClick={submit}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Save draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
