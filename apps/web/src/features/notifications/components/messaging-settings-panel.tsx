'use client';

import {
  MESSAGE_CHANNEL_LABELS,
  MESSAGE_CHANNELS,
  MESSAGE_EVENT_DEFINITIONS,
  MESSAGE_EVENTS,
  type MessageChannel,
  type MessageEvent,
  type NotificationSettings,
  type NotificationTemplate,
  REMINDER_HOURS_OPTIONS,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from '@salon/shared';
import { ArrowDown, ArrowUp, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage } from '@/lib/form-errors';
import { usePermission } from '@/stores/session-store';
import {
  type TemplatePreview,
  useNotificationSettings,
  usePreviewTemplate,
  useResetTemplate,
  useSaveTemplate,
  useTemplates,
  useUpdateNotificationSettings,
} from '../api/use-notifications';
import { minutesToTime, timeToMinutes } from './message-bits';

const LOCALE_LABEL: Record<SupportedLocale, string> = {
  'en-LK': 'English',
  'si-LK': 'සිංහල',
  'ta-LK': 'தமிழ்',
};

const MESSAGE_SWITCHES = [
  ['confirmations', 'Booking confirmations', 'When an appointment is booked.'],
  ['reschedules', 'Booking moved', 'When an upcoming appointment moves.'],
  ['cancellations', 'Booking cancelled', 'When an upcoming appointment is cancelled.'],
  ['reminders', 'Reminders', 'Before each appointment.'],
  ['expiryNotices', 'Package and membership expiry', 'A week before they end.'],
] as const;

/**
 * Settings → Messages (Phase 8): which client messages go out, on which
 * channels in which order, when, and in which words. Clients still get a
 * message only on a channel they agreed to.
 */
export function MessagingSettingsPanel() {
  const canManage = usePermission('notifications.manage');
  const settings = useNotificationSettings();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messages"
        description="Confirmations, reminders and notices to clients. Each client gets them only on channels they agreed to."
      />
      {settings.isError ? (
        <QueryError error={settings.error} onRetry={() => void settings.refetch()} />
      ) : !settings.data ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <SettingsForm
          key={settings.data.updatedAt ?? 'new'}
          settings={settings.data}
          canManage={canManage}
        />
      )}
      {canManage && <TemplatesCard />}
    </div>
  );
}

function SettingsForm({
  settings,
  canManage,
}: {
  settings: NotificationSettings;
  canManage: boolean;
}) {
  const update = useUpdateNotificationSettings();
  const [form, setForm] = useState({
    channels: settings.channels,
    channelOrder: settings.channelOrder,
    confirmations: settings.confirmations,
    reschedules: settings.reschedules,
    cancellations: settings.cancellations,
    reminders: settings.reminders,
    reminderHoursBefore: settings.reminderHoursBefore,
    expiryNotices: settings.expiryNotices,
    quietStart: minutesToTime(settings.quietHoursStart),
    quietEnd: minutesToTime(settings.quietHoursEnd),
  });
  const [failure, setFailure] = useState<string | null>(null);
  const available = new Set(settings.availableChannels);
  const quietInvalid = Boolean(form.quietStart) !== Boolean(form.quietEnd);

  const move = (channel: MessageChannel, by: -1 | 1) => {
    const order = [...form.channelOrder];
    const i = order.indexOf(channel);
    const j = i + by;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j]!, order[i]!];
    setForm({ ...form, channelOrder: order });
  };

  const save = () => {
    setFailure(null);
    update.mutate(
      {
        channels: form.channels,
        channelOrder: form.channelOrder,
        confirmations: form.confirmations,
        reschedules: form.reschedules,
        cancellations: form.cancellations,
        reminders: form.reminders,
        reminderHoursBefore: form.reminderHoursBefore,
        expiryNotices: form.expiryNotices,
        quietHoursStart: timeToMinutes(form.quietStart),
        quietHoursEnd: timeToMinutes(form.quietEnd),
      },
      {
        onSuccess: () => toast.success('Message settings saved'),
        onError: (error) => setFailure(errorMessage(error)),
      },
    );
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Channels</CardTitle>
          <CardDescription>
            Each client gets a message on the first channel here that is on, that they agreed to,
            and that we have their number or email for.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2">
            {form.channelOrder.map((channel, i) => (
              <li key={channel} className="flex items-center gap-3 rounded-md border px-3 py-2">
                <span className="w-5 text-sm text-muted-foreground tabular-nums">{i + 1}.</span>
                <Checkbox
                  id={`channel-${channel}`}
                  checked={form.channels[channel]}
                  disabled={!canManage}
                  onCheckedChange={(v) =>
                    setForm({ ...form, channels: { ...form.channels, [channel]: v === true } })
                  }
                />
                <Label htmlFor={`channel-${channel}`} className="flex-1 font-normal">
                  {MESSAGE_CHANNEL_LABELS[channel]}
                  {!available.has(channel) && (
                    <Badge variant="muted" className="ml-2">
                      Not set up on this platform
                    </Badge>
                  )}
                </Label>
                {canManage && (
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${MESSAGE_CHANNEL_LABELS[channel]} up`}
                      disabled={i === 0}
                      onClick={() => move(channel, -1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${MESSAGE_CHANNEL_LABELS[channel]} down`}
                      disabled={i === form.channelOrder.length - 1}
                      onClick={() => move(channel, 1)}
                    >
                      <ArrowDown />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">What to send</CardTitle>
          <CardDescription>Walk-ins and guests without a client profile get none.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {MESSAGE_SWITCHES.map(([key, label, hint]) => (
            <div key={key} className="flex items-start gap-3">
              <Checkbox
                id={`send-${key}`}
                checked={form[key]}
                disabled={!canManage}
                onCheckedChange={(v) => setForm({ ...form, [key]: v === true })}
              />
              <Label htmlFor={`send-${key}`} className="grid gap-0.5 font-normal">
                <span className="font-medium">{label}</span>
                <span className="text-xs text-muted-foreground">{hint}</span>
              </Label>
            </div>
          ))}
          <div className="grid gap-4 pt-2 sm:grid-cols-3">
            <FormField id="reminder-hours" label="Remind">
              <NativeSelect
                disabled={!canManage || !form.reminders}
                value={String(form.reminderHoursBefore)}
                onChange={(e) => setForm({ ...form, reminderHoursBefore: Number(e.target.value) })}
              >
                {REMINDER_HOURS_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {h} hours before
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField
              id="quiet-start"
              label="Quiet from"
              error={quietInvalid ? 'Set both times, or neither' : undefined}
            >
              <Input
                type="time"
                disabled={!canManage}
                value={form.quietStart}
                onChange={(e) => setForm({ ...form, quietStart: e.target.value })}
              />
            </FormField>
            <FormField id="quiet-end" label="until">
              <Input
                type="time"
                disabled={!canManage}
                value={form.quietEnd}
                onChange={(e) => setForm({ ...form, quietEnd: e.target.value })}
              />
            </FormField>
          </div>
          <p className="text-xs text-muted-foreground">
            Reminders and campaigns wait for the end of quiet hours (a reminder never later than
            half an hour before the appointment). Confirmations go out at once.
          </p>
        </CardContent>
      </Card>

      {canManage && (
        <div className="space-y-3 xl:col-span-2">
          {failure && <FormAlert>{failure}</FormAlert>}
          <Button disabled={update.isPending || quietInvalid} onClick={save}>
            {update.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Save settings
          </Button>
        </div>
      )}
    </div>
  );
}

function TemplatesCard() {
  const [locale, setLocale] = useState<SupportedLocale>('en-LK');
  const [event, setEvent] = useState<MessageEvent>('appointment.confirmation');
  const [channel, setChannel] = useState<MessageChannel>('SMS');
  const templates = useTemplates(locale);
  const current = templates.data?.find((t) => t.event === event && t.channel === channel);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Wording</CardTitle>
        <CardDescription>
          Each message has a built-in text in English, Sinhala and Tamil. Change it to sound like
          your business; clients get the language on their profile.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField id="template-event" label="Message">
            <NativeSelect value={event} onChange={(e) => setEvent(e.target.value as MessageEvent)}>
              {MESSAGE_EVENTS.map((e) => (
                <option key={e} value={e}>
                  {MESSAGE_EVENT_DEFINITIONS[e].label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="template-channel" label="Channel">
            <NativeSelect
              value={channel}
              onChange={(e) => setChannel(e.target.value as MessageChannel)}
            >
              {MESSAGE_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {MESSAGE_CHANNEL_LABELS[c]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="template-locale" label="Language">
            <NativeSelect
              value={locale}
              onChange={(e) => setLocale(e.target.value as SupportedLocale)}
            >
              {SUPPORTED_LOCALES.map((l) => (
                <option key={l} value={l}>
                  {LOCALE_LABEL[l]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        {templates.isError ? (
          <QueryError error={templates.error} onRetry={() => void templates.refetch()} />
        ) : !current ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <TemplateEditor
            key={`${event}|${channel}|${locale}|${current.updatedAt}`}
            template={current}
          />
        )}
      </CardContent>
    </Card>
  );
}

function TemplateEditor({ template }: { template: NotificationTemplate }) {
  const save = useSaveTemplate();
  const reset = useResetTemplate();
  const preview = usePreviewTemplate();
  const [subject, setSubject] = useState(template.subject ?? '');
  const [body, setBody] = useState(template.body);
  const [waName, setWaName] = useState(template.whatsappTemplateName ?? '');
  const [rendered, setRendered] = useState<TemplatePreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const key = { event: template.event, channel: template.channel, locale: template.locale };
  const isEmail = template.channel === 'EMAIL';
  const previewMutate = preview.mutate;

  // Preview as the text changes (debounced): rendered words, SMS parts, unknown placeholders.
  useEffect(() => {
    const timer = setTimeout(
      () =>
        previewMutate(
          { ...key, subject: isEmail ? subject : null, body },
          { onSuccess: setRendered, onError: () => setRendered(null) },
        ),
      400,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, body]);

  const submit = () => {
    setFailure(null);
    save.mutate(
      {
        ...key,
        subject: isEmail ? subject.trim() || null : null,
        body: body.trim(),
        whatsappTemplateName: template.channel === 'WHATSAPP' ? waName.trim() || null : null,
      },
      {
        onSuccess: () => toast.success('Wording saved'),
        onError: (error) => setFailure(errorMessage(error)),
      },
    );
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {MESSAGE_EVENT_DEFINITIONS[template.event].description} Placeholders:{' '}
          {template.variables.map((v) => (
            <code key={v} className="mr-1 rounded bg-muted px-1">{`{{${v}}}`}</code>
          ))}
        </p>
        {isEmail && (
          <FormField id="template-subject" label="Subject">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
          </FormField>
        )}
        <FormField id="template-body" label="Text">
          <Textarea rows={isEmail ? 8 : 4} value={body} onChange={(e) => setBody(e.target.value)} />
        </FormField>
        {template.channel === 'WHATSAPP' && (
          <FormField
            id="template-wa-name"
            label="WhatsApp template name"
            hint="WhatsApp sends only templates Meta approved. Leave empty to use the platform's."
          >
            <Input value={waName} onChange={(e) => setWaName(e.target.value)} />
          </FormField>
        )}
        {failure && <FormAlert>{failure}</FormAlert>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={save.isPending || !body.trim()} onClick={submit}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Save wording
          </Button>
          {template.customised && (
            <Button
              variant="outline"
              disabled={reset.isPending}
              onClick={() =>
                reset.mutate(key, {
                  onSuccess: () => toast.success('Back to the built-in text'),
                  onError: (error) => toast.error(errorMessage(error)),
                })
              }
            >
              Use built-in text
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">
          Preview{' '}
          {template.customised ? (
            <Badge variant="info">Your wording</Badge>
          ) : (
            <Badge variant="muted">Built-in</Badge>
          )}
        </p>
        {rendered ? (
          <>
            {rendered.subject && <p className="text-sm font-medium">{rendered.subject}</p>}
            <p className="rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">{rendered.body}</p>
            {rendered.sms && (
              <p className="text-xs text-muted-foreground">
                {rendered.sms.characters} characters ({rendered.sms.encoding}) ·{' '}
                {rendered.sms.segments} SMS {rendered.sms.segments === 1 ? 'part' : 'parts'}
              </p>
            )}
            {rendered.unknownPlaceholders.length > 0 && (
              <p className="text-xs text-destructive">
                Unknown placeholders:{' '}
                {rendered.unknownPlaceholders.map((p) => `{{${p}}}`).join(', ')}
              </p>
            )}
          </>
        ) : (
          <Skeleton className="h-24 w-full" />
        )}
      </div>
    </div>
  );
}
