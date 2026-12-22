'use client';

import {
  addDays,
  depositAmount,
  localDate,
  type OnlineBookingCreated,
  ONLINE_BOOKING_LIMITS,
  type PublicBusiness,
  type PublicService,
  sumMoney,
} from '@salon/shared';
import { CalendarCheck2, Clock, Loader2, MapPin, Phone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api-client';
import { errorMessage } from '@/lib/form-errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  type PublicConsentInput,
  useCreatePublicBooking,
  useJoinPublicWaitlist,
  usePublicBusiness,
  usePublicCatalogue,
  usePublicSlots,
} from '../api/use-online-booking';
import { openCheckout } from '../lib/checkout';

const NO_CONSENT = { sms: false, whatsapp: false, email: false };

/**
 * The public booking page (/book/<slug>): no account, no sign-in. The client
 * picks a branch, services, optionally a staff member, a free time, and
 * leaves their name and mobile. With a deposit due they go on to the
 * provider's checkout; the time is held for them meanwhile.
 */
export function PublicBookingPage({ slug }: { slug: string }) {
  const business = usePublicBusiness(slug);

  if (business.isPending) return <Skeleton className="h-[32rem] w-full" />;
  if (business.isError) {
    return (
      <EmptyState
        icon={CalendarCheck2}
        title="Online booking is not available"
        description="This business does not take bookings online at the moment. Please call them to book."
      />
    );
  }
  return <BookingFlow slug={slug} business={business.data} />;
}

function BookingFlow({ slug, business }: { slug: string; business: PublicBusiness }) {
  const router = useRouter();
  const [branchId, setBranchId] = useState<string | null>(
    business.branches.length === 1 ? business.branches[0]!.id : null,
  );
  const branch = business.branches.find((b) => b.id === branchId) ?? null;
  const timeZone = branch?.timezone ?? 'UTC';
  const ctx = { locale: business.defaultLocale, currency: business.currencyCode, timeZone };
  const fmt = (amount: string) => formatMoney(amount, ctx);

  const catalogue = usePublicCatalogue(slug, branchId);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const today = localDate(new Date(), timeZone);
  const lastDate = addDays(today, business.horizonDays);
  const [date, setDate] = useState(today);
  const [startsAt, setStartsAt] = useState<string | null>(null);

  const services = catalogue.data?.services ?? [];
  const chosen = serviceIds
    .map((id) => services.find((s) => s.id === id))
    .filter((s): s is PublicService => Boolean(s));
  // Staff who perform every chosen service.
  const staffOptions = useMemo(() => {
    if (!chosen.length) return [];
    return chosen[0]!.staff.filter((e) =>
      chosen.every((s) => s.staff.some((other) => other.id === e.id)),
    );
  }, [chosen]);

  const slots = usePublicSlots(
    slug,
    branchId && serviceIds.length && date
      ? { branchId, date, serviceIds, ...(employeeId ? { employeeId } : {}) }
      : null,
  );

  const total = sumMoney(chosen.map((s) => s.price));
  const deposit =
    business.depositMode === 'NONE'
      ? '0.00'
      : depositAmount(business.depositMode, business.depositValue, total);
  const minutes = chosen.reduce((sum, s) => sum + s.durationMinutes, 0);

  const toggle = (id: string) => {
    setStartsAt(null);
    setEmployeeId('');
    setServiceIds((current) =>
      current.includes(id)
        ? current.filter((x) => x !== id)
        : current.length >= ONLINE_BOOKING_LIMITS.maxServices
          ? current
          : [...current, id],
    );
  };

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="font-display text-3xl font-semibold">{business.name}</h1>
        {business.welcomeMessage && (
          <p className="text-muted-foreground">{business.welcomeMessage}</p>
        )}
      </header>

      {business.branches.length > 1 && (
        <Step n={1} title="Where">
          <div className="grid gap-2 sm:grid-cols-2">
            {business.branches.map((b) => (
              <ChoiceButton
                key={b.id}
                selected={b.id === branchId}
                onClick={() => {
                  setBranchId(b.id);
                  setServiceIds([]);
                  setStartsAt(null);
                }}
              >
                <span className="font-medium">{b.name}</span>
                {b.city && <span className="text-xs text-muted-foreground">{b.city}</span>}
              </ChoiceButton>
            ))}
          </div>
        </Step>
      )}

      {branch && (
        <Step n={business.branches.length > 1 ? 2 : 1} title="What would you like?">
          {catalogue.isPending ? (
            <Skeleton className="h-40 w-full" />
          ) : services.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No services can be booked online here yet. Please call {branch.phone ?? 'the salon'}.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {services.map((s) => (
                <li key={s.id} className="flex items-start gap-3 p-3">
                  <Checkbox
                    id={`svc-${s.id}`}
                    checked={serviceIds.includes(s.id)}
                    disabled={
                      !serviceIds.includes(s.id) &&
                      serviceIds.length >= ONLINE_BOOKING_LIMITS.maxServices
                    }
                    onCheckedChange={() => toggle(s.id)}
                  />
                  <Label htmlFor={`svc-${s.id}`} className="grid flex-1 gap-0.5 font-normal">
                    <span className="font-medium">{s.name}</span>
                    {s.description && (
                      <span className="text-xs text-muted-foreground">{s.description}</span>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {s.durationMinutes} min
                      {s.categoryName ? ` · ${s.categoryName}` : ''}
                    </span>
                  </Label>
                  <span className="text-sm font-medium tabular-nums">{fmt(s.price)}</span>
                </li>
              ))}
            </ul>
          )}
          {business.allowStaffChoice && staffOptions.length > 1 && (
            <FormField id="staff" label="With" className="pt-3">
              <NativeSelect
                value={employeeId}
                onChange={(e) => {
                  setEmployeeId(e.target.value);
                  setStartsAt(null);
                }}
              >
                <option value="">Anyone available</option>
                {staffOptions.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
        </Step>
      )}

      {branch && chosen.length > 0 && (
        <Step n={business.branches.length > 1 ? 3 : 2} title="When">
          <FormField
            id="date"
            label="Date"
            className="max-w-48"
            hint={`Book up to ${business.horizonDays} days ahead.`}
          >
            <Input
              type="date"
              min={today}
              max={lastDate}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setStartsAt(null);
              }}
            />
          </FormField>
          <div className="pt-3" aria-live="polite">
            {slots.isPending ? (
              <Skeleton className="h-24 w-full" />
            ) : slots.isError ? (
              <FormAlert>{errorMessage(slots.error)}</FormAlert>
            ) : slots.data.length === 0 ? (
              <NoTimes
                slug={slug}
                branchId={branch.id}
                date={date}
                service={chosen.length === 1 ? chosen[0]! : null}
                employeeId={employeeId || undefined}
                locale={business.defaultLocale}
              />
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {slots.data.map((slot) => (
                  <ChoiceButton
                    key={slot.startsAt}
                    selected={slot.startsAt === startsAt}
                    onClick={() => setStartsAt(slot.startsAt)}
                    className="items-center py-2"
                  >
                    {formatDateTime(slot.startsAt, ctx, { timeStyle: 'short' })}
                  </ChoiceButton>
                ))}
              </div>
            )}
          </div>
        </Step>
      )}

      {branch && startsAt && (
        <DetailsStep
          n={business.branches.length > 1 ? 4 : 3}
          slug={slug}
          locale={business.defaultLocale}
          request={{
            branchId: branch.id,
            date,
            serviceIds,
            ...(employeeId ? { employeeId } : {}),
            startsAt,
          }}
          summary={
            <dl className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm">
              <Row label="When">
                {formatDateTime(startsAt, ctx, { dateStyle: 'full', timeStyle: 'short' })}
              </Row>
              <Row label="What">
                {chosen.map((s) => s.name).join(', ')} ({minutes} min)
              </Row>
              <Row label="Price">{fmt(total)}</Row>
              {deposit !== '0.00' && <Row label="Deposit to pay now">{fmt(deposit)}</Row>}
            </dl>
          }
          policy={business.policy}
          cancellationHours={business.cancellationHours}
          onBooked={(created) => {
            if (created.payment) {
              openCheckout(created.payment);
              return;
            }
            router.push(`/book/${slug}/booking?t=${encodeURIComponent(created.manageToken)}&new=1`);
          }}
          onSlotTaken={() => {
            setStartsAt(null);
            void slots.refetch();
          }}
        />
      )}

      {branch && (
        <footer className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-4 text-sm text-muted-foreground">
          {(branch.addressLine1 || branch.city) && (
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden />
              {[branch.addressLine1, branch.city].filter(Boolean).join(', ')}
            </span>
          )}
          {branch.phone && (
            <a href={`tel:${branch.phone}`} className="flex items-center gap-1.5 hover:underline">
              <Phone className="size-4" aria-hidden />
              {branch.phone}
            </a>
          )}
        </footer>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------

function DetailsStep({
  n,
  slug,
  locale,
  request,
  summary,
  policy,
  cancellationHours,
  onBooked,
  onSlotTaken,
}: {
  n: number;
  slug: string;
  locale: string;
  request: {
    branchId: string;
    date: string;
    serviceIds: string[];
    employeeId?: string;
    startsAt: string;
  };
  summary: React.ReactNode;
  policy: string | null;
  cancellationHours: number;
  onBooked: (created: OnlineBookingCreated) => void;
  onSlotTaken: () => void;
}) {
  const create = useCreatePublicBooking(slug);
  const [client, setClient] = useState({ fullName: '', phone: '', email: '' });
  const [consent, setConsent] = useState<PublicConsentInput>({
    reminders: { sms: true, whatsapp: false, email: false },
    marketing: NO_CONSENT,
  });
  const [notes, setNotes] = useState('');
  const [website, setWebsite] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const incomplete = client.fullName.trim().length < 2 || client.phone.trim().length < 9;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (incomplete || create.isPending) return;
    setFailure(null);
    create.mutate(
      {
        ...request,
        client: {
          fullName: client.fullName.trim(),
          phone: client.phone.trim(),
          email: client.email.trim() || null,
        },
        consent,
        notes: notes.trim() || null,
        locale,
        website,
      },
      {
        onSuccess: onBooked,
        onError: (error) => {
          setFailure(errorMessage(error));
          if (error instanceof ApiError && error.status === 409) onSlotTaken();
        },
      },
    );
  };

  return (
    <Step n={n} title="Your details">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {summary}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="client-name" label="Your name">
            <Input
              autoComplete="name"
              maxLength={150}
              value={client.fullName}
              onChange={(e) => setClient({ ...client, fullName: e.target.value })}
            />
          </FormField>
          <FormField id="client-phone" label="Mobile number" hint="We send your confirmation here.">
            <Input
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              maxLength={20}
              value={client.phone}
              onChange={(e) => setClient({ ...client, phone: e.target.value })}
            />
          </FormField>
          <FormField id="client-email" label="Email (optional)">
            <Input
              type="email"
              autoComplete="email"
              maxLength={254}
              value={client.email}
              onChange={(e) => setClient({ ...client, email: e.target.value })}
            />
          </FormField>
        </div>
        <FormField id="client-notes" label="Anything we should know? (optional)">
          <Textarea
            maxLength={500}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>
        {/* Bots fill every field; people never see this one. */}
        <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden">
          <label htmlFor="website">Website</label>
          <input
            id="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Messages</legend>
          <ConsentBox
            id="consent-sms"
            checked={consent.reminders.sms}
            onChange={(sms) => setConsent({ ...consent, reminders: { ...consent.reminders, sms } })}
          >
            Text me my confirmation and reminders
          </ConsentBox>
          <ConsentBox
            id="consent-whatsapp"
            checked={consent.reminders.whatsapp}
            onChange={(whatsapp) =>
              setConsent({ ...consent, reminders: { ...consent.reminders, whatsapp } })
            }
          >
            …on WhatsApp too
          </ConsentBox>
          {client.email.trim() && (
            <ConsentBox
              id="consent-email"
              checked={consent.reminders.email}
              onChange={(email) =>
                setConsent({ ...consent, reminders: { ...consent.reminders, email } })
              }
            >
              …and by email
            </ConsentBox>
          )}
          <ConsentBox
            id="consent-marketing"
            checked={consent.marketing.sms}
            onChange={(sms) => setConsent({ ...consent, marketing: { ...NO_CONSENT, sms } })}
          >
            Send me offers and news by text (optional, stop any time)
          </ConsentBox>
        </fieldset>
        {(policy || cancellationHours > 0) && (
          <p className="text-xs text-muted-foreground">
            {policy ? `${policy} ` : ''}
            You can cancel online up to {cancellationHours} hours before your appointment.
          </p>
        )}
        {failure && <FormAlert>{failure}</FormAlert>}
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={incomplete || create.isPending}
        >
          {create.isPending && <Loader2 className="animate-spin" aria-hidden />}
          Book now
        </Button>
      </form>
    </Step>
  );
}

/** No free time that day: offer the waitlist (one service at a time). */
function NoTimes({
  slug,
  branchId,
  date,
  service,
  employeeId,
  locale,
}: {
  slug: string;
  branchId: string;
  date: string;
  service: PublicService | null;
  employeeId?: string;
  locale: string;
}) {
  const join = useJoinPublicWaitlist(slug);
  const [open, setOpen] = useState(false);
  const [client, setClient] = useState({ fullName: '', phone: '' });

  if (join.isSuccess) {
    return (
      <FormAlert tone="info">
        You are on the waitlist for {join.data.serviceName}. We will text you if a time opens up on
        that day.
      </FormAlert>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-dashed p-4 text-sm">
      <p className="flex items-center gap-2 text-muted-foreground">
        <Clock className="size-4" aria-hidden />
        No free times that day. Try another date
        {service ? ', or join the waitlist.' : '.'}
      </p>
      {service && !open && (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Join the waitlist
        </Button>
      )}
      {service && open && (
        <form
          className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            join.mutate({
              branchId,
              serviceId: service.id,
              ...(employeeId ? { employeeId } : {}),
              date,
              client: { fullName: client.fullName.trim(), phone: client.phone.trim() },
              consent: {
                reminders: { sms: true, whatsapp: false, email: false },
                marketing: NO_CONSENT,
              },
              locale,
            });
          }}
        >
          <FormField id="wl-name" label="Your name">
            <Input
              autoComplete="name"
              value={client.fullName}
              onChange={(e) => setClient({ ...client, fullName: e.target.value })}
            />
          </FormField>
          <FormField id="wl-phone" label="Mobile number">
            <Input
              type="tel"
              autoComplete="tel"
              value={client.phone}
              onChange={(e) => setClient({ ...client, phone: e.target.value })}
            />
          </FormField>
          <Button
            type="submit"
            disabled={
              join.isPending || client.fullName.trim().length < 2 || client.phone.trim().length < 9
            }
          >
            {join.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Join
          </Button>
          {join.isError && (
            <FormAlert className="sm:col-span-3">{errorMessage(join.error)}</FormAlert>
          )}
        </form>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">
            {n}
          </span>
          {title}
        </CardTitle>
        <CardDescription className="sr-only">Step {n}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function ChoiceButton({
  selected,
  onClick,
  className,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'flex flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left text-sm transition-colors',
        selected
          ? 'border-primary bg-primary text-primary-foreground'
          : 'hover:border-primary/50 hover:bg-muted',
        className,
      )}
    >
      {children}
    </button>
  );
}

function ConsentBox({
  id,
  checked,
  onChange,
  children,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <Label htmlFor={id} className="font-normal">
        {children}
      </Label>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}
