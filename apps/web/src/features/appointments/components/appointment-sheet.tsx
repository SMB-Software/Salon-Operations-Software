'use client';

import {
  APPOINTMENT_TRANSITIONS,
  type Appointment,
  type AppointmentStatus,
  type CalendarEmployee,
  EDITABLE_STATUSES,
  toZonedParts,
  zonedTimeToUtc,
} from '@salon/shared';
import { CreditCard, Loader2, ReceiptText, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { usePhoneFormatter } from '@/features/customers/components/customer-form';
import { OnlineBookingNote } from '@/features/online-booking/components/online-booking-note';
import { TIME_OPTIONS } from '@/features/employees/lib/time-options';
import { useInvoices } from '@/features/sales/api/use-sales';
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  useAppointment,
  useAppointmentHistory,
  useRescheduleAppointment,
  useSetAppointmentStatus,
} from '../api/use-appointments';
import { AppointmentStatusBadge } from './appointment-status';

/** Statuses that can be checked out at the point of sale. */
const CHECKOUT_READY: readonly AppointmentStatus[] = ['CHECKED_IN', 'IN_SERVICE', 'COMPLETED'];

const OVERRIDABLE = new Set(['BRANCH_CLOSED', 'OUTSIDE_BUSINESS_HOURS', 'EMPLOYEE_NOT_WORKING']);

/** Appointment details: status actions, move (without dragging), history. */
export function AppointmentSheet({
  appointmentId,
  timeZone,
  employees,
  onClose,
}: {
  appointmentId: string | null;
  timeZone: string;
  employees: CalendarEmployee[];
  onClose: () => void;
}) {
  const appointment = useAppointment(appointmentId);
  return (
    <Sheet open={appointmentId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        {appointment.isError ? (
          <div className="p-6">
            <SheetHeader className="p-0">
              <SheetTitle>Appointment</SheetTitle>
            </SheetHeader>
            <QueryError error={appointment.error} onRetry={() => void appointment.refetch()} />
          </div>
        ) : !appointment.data ? (
          <div className="space-y-4 p-6">
            <SheetHeader className="p-0">
              <SheetTitle>Appointment</SheetTitle>
            </SheetHeader>
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <Details
            key={appointment.data.updatedAt}
            appointment={appointment.data}
            timeZone={timeZone}
            employees={employees}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Details({
  appointment: a,
  timeZone,
  employees,
}: {
  appointment: Appointment;
  timeZone: string;
  employees: CalendarEmployee[];
}) {
  const ctx = { ...useFormatContext(), timeZone };
  const t = useTranslations('appointments');
  const phone = usePhoneFormatter();
  const canUpdate = usePermission('appointments.update');
  const canCancel = usePermission('appointments.cancel');
  const canSell = usePermission('sales.create');
  const canSeeSales = usePermission('sales.view');
  const ready = CHECKOUT_READY.includes(a.status);
  // The visit's live invoice, if it was already checked out.
  const billed = useInvoices(
    { appointmentId: a.id, status: ['ISSUED', 'PAID'], pageSize: 1 },
    { enabled: ready && canSeeSales },
  );
  const invoice = billed.data?.items[0];
  const setStatus = useSetAppointmentStatus();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const editable = EDITABLE_STATUSES.includes(a.status);

  const actions = APPOINTMENT_TRANSITIONS[a.status].filter((to) =>
    to === 'CANCELLED' || to === 'NO_SHOW' ? canCancel : canUpdate,
  );
  const run = (status: AppointmentStatus, cancelReason?: string) =>
    setStatus.mutate(
      { id: a.id, status, reason: cancelReason },
      {
        onSuccess: () => {
          toast.success(t(`status.${status}`));
          setCancelling(false);
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  const time = (iso: string) => formatDateTime(iso, ctx, { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="flex flex-col gap-5 p-4 sm:p-6">
      <SheetHeader className="p-0">
        <div className="flex items-center gap-2">
          <SheetTitle>{a.customer?.fullName ?? a.guestName ?? 'Guest'}</SheetTitle>
          <AppointmentStatusBadge status={a.status} />
        </div>
        <SheetDescription>
          {formatDateTime(a.startsAt, ctx, { weekday: 'long', day: 'numeric', month: 'long' })},{' '}
          {time(a.startsAt)}–{time(a.endsAt)} · {t(`source.${a.source}`)}
        </SheetDescription>
      </SheetHeader>

      {a.customer && (
        <div className="space-y-1 text-sm">
          <Link
            href={`/customers/${a.customer.id}`}
            className="font-medium underline-offset-4 hover:underline"
          >
            Client profile
          </Link>
          {a.customer.phone && <p className="text-muted-foreground">{phone(a.customer.phone)}</p>}
          {a.customer.allergies && (
            <p role="note" className="flex items-start gap-2">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              Allergies: {a.customer.allergies}
            </p>
          )}
        </div>
      )}

      <ul className="divide-y rounded-lg border text-sm">
        {a.lines.map((line) => (
          <li key={line.id} className="flex gap-3 px-3 py-2">
            <span className="w-24 shrink-0 text-muted-foreground tabular-nums">
              {time(line.startsAt)}–{time(line.endsAt)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-medium">{line.serviceName}</span>
              <span className="block text-muted-foreground">
                {line.employeeName}
                {line.resourceName && ` · ${line.resourceName}`}
              </span>
            </span>
            <span className="tabular-nums">{formatMoney(line.price, ctx)}</span>
          </li>
        ))}
        <li className="flex justify-between px-3 py-2 font-medium">
          <span>Total</span>
          <span className="tabular-nums">{formatMoney(a.total, ctx)}</span>
        </li>
      </ul>

      {a.source === 'ONLINE' && <OnlineBookingNote appointmentId={a.id} timeZone={timeZone} />}
      {a.notes && (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm whitespace-pre-wrap">{a.notes}</p>
      )}
      {a.cancellationReason && (
        <p className="text-sm text-muted-foreground">Cancelled: {a.cancellationReason}</p>
      )}

      {invoice ? (
        <Button variant="outline" asChild>
          <Link href={`/sales/invoices/${invoice.id}`}>
            <ReceiptText aria-hidden />
            Invoice {invoice.number}
          </Link>
        </Button>
      ) : (
        ready &&
        canSell &&
        (!canSeeSales || billed.isSuccess) && (
          <Button asChild>
            <Link href={`/pos?appointment=${a.id}`}>
              <CreditCard aria-hidden />
              Check out
            </Link>
          </Button>
        )
      )}

      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions
            .filter((to) => to !== 'CANCELLED')
            .map((to) => (
              <Button
                key={to}
                variant={to === 'NO_SHOW' ? 'outline' : 'default'}
                disabled={setStatus.isPending}
                onClick={() => run(to)}
              >
                {t(`action.${to}`)}
              </Button>
            ))}
          {actions.includes('CANCELLED') && !cancelling && (
            <Button variant="outline" onClick={() => setCancelling(true)}>
              {t('action.CANCELLED')}
            </Button>
          )}
        </div>
      )}
      {cancelling && (
        <div className="space-y-2 rounded-lg border p-3">
          <FormField id="cancel-reason" label="Reason (optional)">
            <Textarea
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCancelling(false)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={setStatus.isPending}
              onClick={() => run('CANCELLED', reason.trim() || undefined)}
            >
              {setStatus.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Cancel appointment
            </Button>
          </div>
        </div>
      )}

      {editable && canUpdate && (
        <MoveForm appointment={a} timeZone={timeZone} employees={employees} />
      )}
      <History id={a.id} timeZone={timeZone} />
    </div>
  );
}

/** Keyboard- and screen-reader-friendly alternative to dragging on the calendar. */
function MoveForm({
  appointment: a,
  timeZone,
  employees,
}: {
  appointment: Appointment;
  timeZone: string;
  employees: CalendarEmployee[];
}) {
  const start = toZonedParts(new Date(a.startsAt), timeZone);
  const single = a.lines.length === 1 ? a.lines[0]! : null;
  const [date, setDate] = useState(start.date);
  const [minute, setMinute] = useState(start.minute);
  const [employeeId, setEmployeeId] = useState(single?.employeeId ?? '');
  const [failure, setFailure] = useState<{ message: string; overridable: boolean } | null>(null);
  const move = useRescheduleAppointment();
  const changed =
    date !== start.date || minute !== start.minute || (single && employeeId !== single.employeeId);

  const submit = (allowOutsideAvailability = false) =>
    move.mutate(
      {
        id: a.id,
        expectedUpdatedAt: a.updatedAt,
        startsAt: zonedTimeToUtc(date, minute, timeZone).toISOString(),
        ...(single && employeeId !== single.employeeId ? { lineId: single.id, employeeId } : {}),
        allowOutsideAvailability,
      },
      {
        onSuccess: () => toast.success('Appointment moved'),
        onError: (error) => {
          const reason = error instanceof ApiError ? error.reason : undefined;
          setFailure({
            message: errorMessage(error),
            overridable: Boolean(reason && OVERRIDABLE.has(reason)),
          });
        },
      },
    );

  return (
    <details className="rounded-lg border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">Move appointment</summary>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <FormField id="move-date" label="Date">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
        <FormField id="move-time" label="Start">
          <NativeSelect value={minute} onChange={(e) => setMinute(Number(e.target.value))}>
            {minute % 15 !== 0 && (
              <option value={minute}>{TIME_OPTIONS.find((t) => t.value === minute)?.label}</option>
            )}
            {TIME_OPTIONS.slice(0, -1).map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {single && (
          <FormField id="move-staff" label="With" className="col-span-2">
            <NativeSelect value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              {!employees.some((e) => e.id === single.employeeId) && (
                <option value={single.employeeId}>{single.employeeName}</option>
              )}
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        )}
      </div>
      {failure && (
        <FormAlert className="mt-3">
          <p>{failure.message}</p>
          {failure.overridable && (
            <Button variant="outline" size="sm" className="mt-2" onClick={() => submit(true)}>
              Move anyway
            </Button>
          )}
        </FormAlert>
      )}
      <div className="mt-3 flex justify-end">
        <Button size="sm" disabled={!changed || move.isPending} onClick={() => submit(false)}>
          {move.isPending && <Loader2 className="animate-spin" aria-hidden />}
          Move
        </Button>
      </div>
    </details>
  );
}

function History({ id, timeZone }: { id: string; timeZone: string }) {
  const history = useAppointmentHistory(id);
  const t = useTranslations('appointments.status');
  const ctx = { ...useFormatContext(), timeZone };
  if (!history.data?.length) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">History</summary>
      <ol className="mt-2 space-y-1 text-muted-foreground">
        {history.data.map((h) => (
          <li key={h.id}>
            {formatDateTime(h.createdAt, ctx)} · {t(h.toStatus)}
            {h.changedBy.name && ` · ${h.changedBy.name}`}
            {h.reason && ` · ${h.reason}`}
          </li>
        ))}
      </ol>
    </details>
  );
}
