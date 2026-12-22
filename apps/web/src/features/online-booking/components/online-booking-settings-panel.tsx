'use client';

import {
  DEPOSIT_MODE_LABELS,
  DEPOSIT_MODES,
  type DepositMode,
  ONLINE_BOOKING_LIMITS as LIMITS,
  type OnlineBookingSettings,
} from '@salon/shared';
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { useState } from 'react';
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
import { useServices } from '@/features/services/api/use-services';
import { errorMessage } from '@/lib/form-errors';
import { usePermission } from '@/stores/session-store';
import {
  useOnlineBookingSettings,
  useUpdateOnlineBookingSettings,
} from '../api/use-online-booking';

const LEAD_TIMES = [0, 30, 60, 120, 240, 720, 1440, 2880];
const leadLabel = (m: number) =>
  m === 0
    ? 'No notice'
    : m < 60
      ? `${m} minutes`
      : m < 1440
        ? `${m / 60} hours`
        : `${m / 1440} days`;

/**
 * Settings → Online booking (Phase 9): the public booking page's switch and
 * link, the services it offers, how far ahead and how late clients may book
 * or cancel, and the deposit taken online.
 */
export function OnlineBookingSettingsPanel() {
  const canManage = usePermission('online-booking.manage');
  const settings = useOnlineBookingSettings();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Online booking"
        description="Let clients book themselves from a link you share: on your website, social pages or messages."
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
    </div>
  );
}

function SettingsForm({
  settings,
  canManage,
}: {
  settings: OnlineBookingSettings;
  canManage: boolean;
}) {
  const update = useUpdateOnlineBookingSettings();
  const services = useServices({ status: 'active' });
  const [form, setForm] = useState({
    enabled: settings.enabled,
    leadTimeMinutes: settings.leadTimeMinutes,
    horizonDays: String(settings.horizonDays),
    cancellationHours: String(settings.cancellationHours),
    allowStaffChoice: settings.allowStaffChoice,
    depositMode: settings.depositMode,
    depositValue: settings.depositValue ?? '',
    depositHoldMinutes: String(settings.depositHoldMinutes),
    welcomeMessage: settings.welcomeMessage ?? '',
    policy: settings.policy ?? '',
    serviceIds: new Set(settings.serviceIds),
  });
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const inRange = (value: string, range: { min: number; max: number }) =>
    /^\d+$/.test(value) && Number(value) >= range.min && Number(value) <= range.max;
  const problems = {
    horizonDays: inRange(form.horizonDays, LIMITS.horizonDays)
      ? undefined
      : `From ${LIMITS.horizonDays.min} to ${LIMITS.horizonDays.max} days`,
    cancellationHours: inRange(form.cancellationHours, LIMITS.cancellationHours)
      ? undefined
      : `From ${LIMITS.cancellationHours.min} to ${LIMITS.cancellationHours.max} hours`,
    depositHoldMinutes:
      form.depositMode === 'NONE' || inRange(form.depositHoldMinutes, LIMITS.depositHoldMinutes)
        ? undefined
        : `From ${LIMITS.depositHoldMinutes.min} to ${LIMITS.depositHoldMinutes.max} minutes`,
    depositValue:
      form.depositMode === 'NONE'
        ? undefined
        : form.depositMode === 'FIXED'
          ? /^\d{1,10}(\.\d{1,2})?$/.test(form.depositValue) && Number(form.depositValue) > 0
            ? undefined
            : 'Enter an amount'
          : Number(form.depositValue) > 0 && Number(form.depositValue) <= 100
            ? undefined
            : 'Enter a percentage from 1 to 100',
  };
  const blocked = Object.values(problems).some(Boolean);

  const save = () => {
    if (blocked) return;
    setFailure(null);
    update.mutate(
      {
        enabled: form.enabled,
        leadTimeMinutes: form.leadTimeMinutes,
        horizonDays: Number(form.horizonDays),
        cancellationHours: Number(form.cancellationHours),
        allowStaffChoice: form.allowStaffChoice,
        depositMode: form.depositMode,
        depositValue: form.depositMode === 'NONE' ? null : form.depositValue,
        ...(form.depositMode === 'NONE'
          ? {}
          : { depositHoldMinutes: Number(form.depositHoldMinutes) }),
        welcomeMessage: form.welcomeMessage.trim() || null,
        policy: form.policy.trim() || null,
        serviceIds: [...form.serviceIds],
      },
      {
        onSuccess: () => toast.success('Online booking saved'),
        onError: (error) => setFailure(errorMessage(error)),
      },
    );
  };

  const copy = async () => {
    await navigator.clipboard.writeText(settings.bookingUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggleService = (id: string, on: boolean) => {
    const next = new Set(form.serviceIds);
    if (on) next.add(id);
    else next.delete(id);
    setForm({ ...form, serviceIds: next });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            Booking page
            <Badge variant={settings.enabled ? 'success' : 'muted'}>
              {settings.enabled ? 'Taking bookings' : 'Off'}
            </Badge>
          </CardTitle>
          <CardDescription>
            Clients book without an account, with their name and mobile number. Bookings appear in
            the calendar as online bookings.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <Checkbox
              id="ob-enabled"
              checked={form.enabled}
              disabled={!canManage}
              onCheckedChange={(v) => setForm({ ...form, enabled: v === true })}
            />
            <Label htmlFor="ob-enabled" className="font-normal">
              Take bookings online
            </Label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input readOnly value={settings.bookingUrl} className="max-w-md font-mono text-xs" />
            <Button variant="outline" size="sm" onClick={() => void copy()}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <a href={settings.bookingUrl} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden />
                Open
              </a>
            </Button>
          </div>
          <FormField id="ob-welcome" label="Welcome message (optional)">
            <Textarea
              rows={2}
              maxLength={500}
              disabled={!canManage}
              value={form.welcomeMessage}
              onChange={(e) => setForm({ ...form, welcomeMessage: e.target.value })}
            />
          </FormField>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Services offered online</CardTitle>
            <CardDescription>
              A service shows at a branch only when someone there performs it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {services.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <ul className="max-h-80 space-y-2 overflow-y-auto">
                {services.data?.items.map((s) => (
                  <li key={s.id} className="flex items-center gap-3">
                    <Checkbox
                      id={`ob-svc-${s.id}`}
                      checked={form.serviceIds.has(s.id)}
                      disabled={!canManage}
                      onCheckedChange={(v) => toggleService(s.id, v === true)}
                    />
                    <Label htmlFor={`ob-svc-${s.id}`} className="font-normal">
                      {s.name}
                      <span className="text-muted-foreground"> · {s.durationMinutes} min</span>
                    </Label>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Rules</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField id="ob-lead" label="Book at least">
              <NativeSelect
                disabled={!canManage}
                value={String(form.leadTimeMinutes)}
                onChange={(e) => setForm({ ...form, leadTimeMinutes: Number(e.target.value) })}
              >
                {[...new Set([...LEAD_TIMES, form.leadTimeMinutes])]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <option key={m} value={m}>
                      {leadLabel(m)} ahead
                    </option>
                  ))}
              </NativeSelect>
            </FormField>
            <FormField id="ob-horizon" label="Up to (days ahead)" error={problems.horizonDays}>
              <Input
                inputMode="numeric"
                disabled={!canManage}
                value={form.horizonDays}
                onChange={(e) => setForm({ ...form, horizonDays: e.target.value.trim() })}
              />
            </FormField>
            <FormField
              id="ob-cancel"
              label="Clients may cancel online until (hours before)"
              error={problems.cancellationHours}
              className="sm:col-span-2"
            >
              <Input
                inputMode="numeric"
                className="max-w-32"
                disabled={!canManage}
                value={form.cancellationHours}
                onChange={(e) => setForm({ ...form, cancellationHours: e.target.value.trim() })}
              />
            </FormField>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Checkbox
                id="ob-staff"
                checked={form.allowStaffChoice}
                disabled={!canManage}
                onCheckedChange={(v) => setForm({ ...form, allowStaffChoice: v === true })}
              />
              <Label htmlFor="ob-staff" className="font-normal">
                Clients may choose who does their service
              </Label>
            </div>
            <FormField
              id="ob-policy"
              label="Policy shown to clients (optional)"
              className="sm:col-span-2"
            >
              <Textarea
                rows={3}
                maxLength={1000}
                disabled={!canManage}
                value={form.policy}
                onChange={(e) => setForm({ ...form, policy: e.target.value })}
              />
            </FormField>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Deposit</CardTitle>
          <CardDescription>
            Paid by card on the payment provider’s page when booking. The time is held while the
            client pays; unpaid bookings are released. A deposit is used at the till as “Online
            deposit”.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!settings.paymentsAvailable && (
            <FormAlert tone="info">
              Online payments are not set up for this installation yet, so deposits can’t be turned
              on.
            </FormAlert>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="ob-deposit-mode" label="Deposit">
              <NativeSelect
                disabled={!canManage || !settings.paymentsAvailable}
                value={form.depositMode}
                onChange={(e) => setForm({ ...form, depositMode: e.target.value as DepositMode })}
              >
                {DEPOSIT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {DEPOSIT_MODE_LABELS[m]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            {form.depositMode !== 'NONE' && (
              <>
                <FormField
                  id="ob-deposit-value"
                  label={form.depositMode === 'FIXED' ? 'Amount' : 'Percent of the price'}
                  error={form.depositValue ? problems.depositValue : undefined}
                >
                  <Input
                    inputMode="decimal"
                    disabled={!canManage}
                    value={form.depositValue}
                    onChange={(e) => setForm({ ...form, depositValue: e.target.value.trim() })}
                  />
                </FormField>
                <FormField
                  id="ob-hold"
                  label="Hold the time for (minutes)"
                  error={problems.depositHoldMinutes}
                >
                  <Input
                    inputMode="numeric"
                    disabled={!canManage}
                    value={form.depositHoldMinutes}
                    onChange={(e) =>
                      setForm({ ...form, depositHoldMinutes: e.target.value.trim() })
                    }
                  />
                </FormField>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {failure && <FormAlert>{failure}</FormAlert>}
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={save} disabled={blocked || update.isPending}>
            {update.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
