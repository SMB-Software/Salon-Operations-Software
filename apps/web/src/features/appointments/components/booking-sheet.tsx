'use client';

import {
  type AvailabilitySlot,
  type CalendarEmployee,
  type Customer,
  localDate,
  minutesToTime,
  type Service,
  toZonedParts,
  zonedTimeToUtc,
} from '@salon/shared';
import { Loader2, Plus, Search, TriangleAlert, UserPlus, X } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useCustomers } from '@/features/customers/api/use-customers';
import { CustomerDialog, usePhoneFormatter } from '@/features/customers/components/customer-form';
import { useEmployees } from '@/features/employees/api/use-employees';
import { TIME_OPTIONS } from '@/features/employees/lib/time-options';
import { useBookableServices } from '@/features/services/api/use-services';
import { formatDuration } from '@/features/services/lib/format-duration';
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { cn } from '@/lib/utils';
import { type BookingItem, useAvailability, useBookAppointment } from '../api/use-appointments';

/** Rules the front desk may consciously override ("book anyway"); never double bookings. */
const OVERRIDABLE = new Set(['BRANCH_CLOSED', 'OUTSIDE_BUSINESS_HOURS', 'EMPLOYEE_NOT_WORKING']);

export interface BookingDefaults {
  date: string;
  /** Minute of day to start at (a tapped calendar slot). */
  minute?: number;
  employeeId?: string;
  walkIn?: boolean;
}

interface Row {
  key: number;
  serviceId: string;
  /** '' = anyone free (availability search picks). */
  employeeId: string;
}

/**
 * Quick booking: client → services (each with a person) → a time → Book.
 * Built for the acceptance target of a multi-service, two-staff booking in
 * under 30 seconds on a tablet (docs/15 Phase 2).
 */
export function BookingSheet({
  open,
  onClose,
  branchId,
  timeZone,
  employees,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  branchId: string;
  timeZone: string;
  employees: CalendarEmployee[];
  defaults: BookingDefaults | null;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        {open && defaults && (
          <BookingForm
            key={JSON.stringify(defaults)}
            branchId={branchId}
            timeZone={timeZone}
            employees={employees}
            defaults={defaults}
            onClose={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function BookingForm({
  branchId,
  timeZone,
  employees,
  defaults,
  onClose,
}: {
  branchId: string;
  timeZone: string;
  employees: CalendarEmployee[];
  defaults: BookingDefaults;
  onClose: () => void;
}) {
  const ctx = useFormatContext();
  const walkIn = defaults.walkIn ?? false;
  const services = useBookableServices(branchId);
  const staffProfiles = useEmployees({ status: 'ACTIVE' });
  const book = useBookAppointment();
  const id = useId();

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [guestName, setGuestName] = useState('');
  const [rows, setRows] = useState<Row[]>([
    { key: 0, serviceId: '', employeeId: defaults.employeeId ?? '' },
  ]);
  const [date, setDate] = useState(defaults.date);
  const [minute, setMinute] = useState<number | null>(() => {
    if (defaults.minute !== undefined) return defaults.minute;
    if (!walkIn) return null;
    // Walk-ins start now (rounded up to five minutes).
    const now = toZonedParts(new Date(), timeZone).minute;
    return Math.ceil(now / 5) * 5;
  });
  const [slot, setSlot] = useState<AvailabilitySlot | null>(null);
  const [notes, setNotes] = useState('');
  const [failure, setFailure] = useState<{ message: string; overridable: boolean } | null>(null);

  const serviceById = useMemo(
    () => new Map((services.data ?? []).map((s) => [s.id, s])),
    [services.data],
  );
  const skills = useMemo(
    () => new Map((staffProfiles.data?.items ?? []).map((e) => [e.id, e.serviceIds])),
    [staffProfiles.data],
  );
  const canDo = (employeeId: string, serviceId: string) => {
    const ids = skills.get(employeeId);
    return !serviceId || !ids || ids.length === 0 || ids.includes(serviceId);
  };

  const chosen = rows.filter((r) => r.serviceId);
  const availability = useAvailability(
    // Walk-ins and tapped slots have a time already: no search needed.
    minute === null && chosen.length
      ? {
          branchId,
          date,
          items: chosen.map((r) => ({ serviceId: r.serviceId, employeeId: r.employeeId || null })),
        }
      : null,
  );

  const updateRow = (key: number, patch: Partial<Row>) => {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setSlot(null);
    setFailure(null);
  };

  /** The items to book: the chosen slot, else back to back from the chosen time. */
  const items: BookingItem[] | null = (() => {
    if (!chosen.length) return null;
    if (slot) {
      return slot.items.map((i) => ({
        serviceId: i.serviceId,
        employeeId: i.employeeId,
        resourceId: i.resourceId,
        startsAt: i.startsAt,
      }));
    }
    if (minute === null || chosen.some((r) => !r.employeeId)) return null;
    let at = zonedTimeToUtc(date, minute, timeZone).getTime();
    return chosen.map((r) => {
      const item = {
        serviceId: r.serviceId,
        employeeId: r.employeeId,
        startsAt: new Date(at).toISOString(),
      };
      at += (serviceById.get(r.serviceId)?.durationMinutes ?? 0) * 60_000;
      return item;
    });
  })();

  const total = chosen.reduce(
    (sum, r) => sum + Number(serviceById.get(r.serviceId)?.price ?? 0),
    0,
  );
  const duration = chosen.reduce(
    (sum, r) => sum + (serviceById.get(r.serviceId)?.durationMinutes ?? 0),
    0,
  );
  const whoOk = Boolean(customer) || guestName.trim().length > 0;

  const submit = (allowOutsideAvailability = false) => {
    if (!items || !whoOk) return;
    book.mutate(
      {
        branchId,
        source: walkIn ? 'WALK_IN' : 'FRONT_DESK',
        customerId: customer?.id ?? null,
        guestName: customer ? null : guestName.trim(),
        notes: notes.trim() || null,
        items,
        allowOutsideAvailability,
      },
      {
        onSuccess: (a) => {
          toast.success(
            `${walkIn ? 'Walk-in checked in' : 'Booked'}: ${a.customer?.fullName ?? a.guestName}, ${formatDateTime(a.startsAt, { ...ctx, timeZone }, { timeStyle: 'short' })}`,
          );
          onClose();
        },
        onError: (error) => {
          const reason = error instanceof ApiError ? error.reason : undefined;
          setFailure({
            message: errorMessage(error),
            overridable: Boolean(reason && OVERRIDABLE.has(reason)),
          });
          if (reason === 'SLOT_TAKEN' || reason === 'RESOURCE_TAKEN') {
            setSlot(null);
            void availability.refetch();
          }
        },
      },
    );
  };

  const today = localDate(new Date(), timeZone);

  return (
    <div className="flex flex-col gap-5 p-4 sm:p-6">
      <SheetHeader className="p-0">
        <SheetTitle>{walkIn ? 'Walk-in' : 'New booking'}</SheetTitle>
        <SheetDescription>
          {walkIn
            ? 'Starts now and is checked in straight away.'
            : 'Pick the client, the services and a time.'}
        </SheetDescription>
      </SheetHeader>

      <ClientPicker
        customer={customer}
        onCustomer={(c) => {
          setCustomer(c);
          setFailure(null);
        }}
        guestName={guestName}
        onGuestName={setGuestName}
      />

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium">Services</legend>
        {rows.map((row, i) => {
          const service = serviceById.get(row.serviceId);
          return (
            <div
              key={row.key}
              className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto]"
            >
              <NativeSelect
                aria-label={`Service ${i + 1}`}
                value={row.serviceId}
                onChange={(e) => {
                  const serviceId = e.target.value;
                  updateRow(row.key, {
                    serviceId,
                    employeeId:
                      row.employeeId && canDo(row.employeeId, serviceId) ? row.employeeId : '',
                  });
                }}
              >
                <option value="">Choose a service</option>
                {(services.data ?? []).map((s: Service) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {formatDuration(s.durationMinutes)}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label={`Staff for service ${i + 1}`}
                value={row.employeeId}
                onChange={(e) => updateRow(row.key, { employeeId: e.target.value })}
              >
                <option value="">Anyone available</option>
                {employees
                  .filter((emp) => canDo(emp.id, row.serviceId))
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName}
                    </option>
                  ))}
              </NativeSelect>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove service ${i + 1}`}
                disabled={rows.length === 1}
                onClick={() => {
                  setRows((all) => all.filter((r) => r.key !== row.key));
                  setSlot(null);
                }}
              >
                <X />
              </Button>
              {service && (
                <p className="text-xs text-muted-foreground sm:col-span-3">
                  {formatMoney(service.price, ctx)}
                  {service.resourceIds.length > 0 &&
                    ' · needs a room or station (assigned automatically)'}
                </p>
              )}
            </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setRows((all) => [
              ...all,
              { key: Math.max(...all.map((r) => r.key)) + 1, serviceId: '', employeeId: '' },
            ])
          }
        >
          <Plus aria-hidden />
          Add another service
        </Button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium">When</legend>
        <div className="grid grid-cols-2 gap-3">
          <FormField id={`${id}-date`} label="Date">
            <Input
              type="date"
              min={today}
              value={date}
              disabled={walkIn}
              onChange={(e) => {
                setDate(e.target.value);
                setSlot(null);
              }}
            />
          </FormField>
          <FormField id={`${id}-time`} label="Start">
            <NativeSelect
              value={minute ?? ''}
              onChange={(e) => {
                setMinute(e.target.value === '' ? null : Number(e.target.value));
                setSlot(null);
              }}
            >
              <option value="">Find a free time</option>
              {minute !== null && minute % 15 !== 0 && (
                <option value={minute}>{minutesToTime(minute)}</option>
              )}
              {TIME_OPTIONS.slice(0, -1).map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        {minute === null && chosen.length > 0 && (
          <SlotPicker
            loading={availability.isFetching && !availability.data}
            slots={availability.data ?? []}
            selected={slot}
            onSelect={setSlot}
            timeZone={timeZone}
          />
        )}
        {minute !== null && chosen.some((r) => !r.employeeId) && (
          <p className="text-sm text-muted-foreground">
            Choose who does each service, or pick “Find a free time”.
          </p>
        )}
      </fieldset>

      <FormField id={`${id}-notes`} label="Notes (optional)">
        <Textarea
          rows={2}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </FormField>

      {failure && (
        <FormAlert>
          <p>{failure.message}</p>
          {failure.overridable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              disabled={book.isPending}
              onClick={() => submit(true)}
            >
              Book anyway
            </Button>
          )}
        </FormAlert>
      )}

      <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t bg-background px-4 py-3 sm:-mx-6 sm:px-6">
        <div className="min-w-0 flex-1 text-sm">
          {chosen.length > 0 ? (
            <>
              <span className="font-medium tabular-nums">{formatMoney(total, ctx)}</span>
              <span className="text-muted-foreground"> · {formatDuration(duration)}</span>
            </>
          ) : (
            <span className="text-muted-foreground">No services yet</span>
          )}
        </div>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!items || !whoOk || book.isPending}
          onClick={() => submit(false)}
        >
          {book.isPending && <Loader2 className="animate-spin" aria-hidden />}
          {walkIn ? 'Check in' : 'Book'}
        </Button>
      </div>
    </div>
  );
}

function SlotPicker({
  loading,
  slots,
  selected,
  onSelect,
  timeZone,
}: {
  loading: boolean;
  slots: AvailabilitySlot[];
  selected: AvailabilitySlot | null;
  onSelect: (slot: AvailabilitySlot) => void;
  timeZone: string;
}) {
  const ctx = useFormatContext();
  const [showAll, setShowAll] = useState(false);
  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Finding free times…
      </p>
    );
  }
  if (slots.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No free time that day. Try another date or person.
      </p>
    );
  }
  const shown = showAll ? slots : slots.slice(0, 12);
  const time = (iso: string) =>
    formatDateTime(iso, { ...ctx, timeZone }, { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Free times" className="flex flex-wrap gap-2">
        {shown.map((slot) => {
          const active = selected?.startsAt === slot.startsAt;
          return (
            <button
              key={slot.startsAt}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelect(slot)}
              className={cn(
                'h-10 min-w-[4.5rem] rounded-md border px-3 text-sm tabular-nums transition-colors hover:bg-accent',
                active && 'border-primary bg-primary text-primary-foreground hover:bg-primary/90',
              )}
            >
              {time(slot.startsAt)}
            </button>
          );
        })}
      </div>
      {slots.length > 12 && !showAll && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="px-0"
          onClick={() => setShowAll(true)}
        >
          Show all {slots.length} times
        </Button>
      )}
    </div>
  );
}

function ClientPicker({
  customer,
  onCustomer,
  guestName,
  onGuestName,
}: {
  customer: Customer | null;
  onCustomer: (customer: Customer | null) => void;
  guestName: string;
  onGuestName: (name: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [guest, setGuest] = useState(false);
  const q = useDeferredValue(search.trim());
  const results = useCustomers({ search: q, pageSize: 6 }, { enabled: q.length >= 2 });
  const phone = usePhoneFormatter();

  if (customer) {
    return (
      <div className="space-y-2">
        <Label>Client</Label>
        <div className="flex items-center gap-3 rounded-lg border bg-accent/40 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="font-medium">{customer.fullName}</p>
            <p className="text-sm text-muted-foreground">
              {phone(customer.phone) ?? customer.email ?? ''}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => onCustomer(null)}>
            Change
          </Button>
        </div>
        {customer.allergies && (
          <p role="note" className="flex items-start gap-2 text-sm text-warning-foreground">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            Allergies: {customer.allergies}
          </p>
        )}
      </div>
    );
  }

  if (guest) {
    return (
      <div className="space-y-2">
        <FormField
          id="booking-guest"
          label="Guest name"
          hint="For someone who doesn't want a client profile."
        >
          <Input
            autoFocus
            value={guestName}
            maxLength={150}
            onChange={(e) => onGuestName(e.target.value)}
          />
        </FormField>
        <Button variant="link" size="sm" className="px-0" onClick={() => setGuest(false)}>
          Find a client instead
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="booking-client-search">Client</Label>
      <div className="relative">
        <Search
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id="booking-client-search"
          autoFocus
          autoComplete="off"
          placeholder="Name or mobile number"
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {q.length >= 2 && (
        <ul className="space-y-1" aria-label="Matching clients">
          {results.data?.items.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onCustomer(c)}
                className="w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
              >
                <span className="font-medium">{c.fullName}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {phone(c.phone) ?? c.email ?? 'no contact'}
                </span>
              </button>
            </li>
          ))}
          {results.data?.items.length === 0 && (
            <li className="px-1 text-sm text-muted-foreground">No client found.</li>
          )}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
          <UserPlus aria-hidden />
          New client
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setGuest(true)}>
          Book as guest
        </Button>
      </div>
      <CustomerDialog
        open={adding}
        initialName={/\d/.test(search) ? '' : search.trim()}
        onClose={() => setAdding(false)}
        onSaved={onCustomer}
      />
    </div>
  );
}
