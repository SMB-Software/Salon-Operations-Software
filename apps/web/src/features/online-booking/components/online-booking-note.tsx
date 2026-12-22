'use client';

import {
  BOOKING_DEPOSIT_STATUS_LABELS,
  formatBookingReference,
  ONLINE_BOOKING_STATUS_LABELS,
} from '@salon/shared';
import { Globe } from 'lucide-react';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { useAppointmentOnlineBooking } from '../api/use-online-booking';

/**
 * The online booking behind an appointment, in the appointment sheet: its
 * reference (clients quote it), whether the deposit was paid, and what is
 * left of it for the till.
 */
export function OnlineBookingNote({
  appointmentId,
  timeZone,
}: {
  appointmentId: string;
  timeZone: string;
}) {
  const booking = useAppointmentOnlineBooking(appointmentId);
  const ctx = { ...useFormatContext(), timeZone };
  const b = booking.data;
  if (!b) return null;
  const deposit = b.deposit;
  return (
    <div className="space-y-1 rounded-lg border border-dashed px-3 py-2 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <Globe className="size-4 text-muted-foreground" aria-hidden />
        Online booking {formatBookingReference(b.reference)} ·{' '}
        {ONLINE_BOOKING_STATUS_LABELS[b.status]}
      </p>
      {b.status === 'PENDING_PAYMENT' && b.holdExpiresAt && (
        <p className="text-muted-foreground">
          Released at {formatDateTime(b.holdExpiresAt, ctx, { timeStyle: 'short' })} unless the
          deposit is paid.
        </p>
      )}
      {deposit && (
        <p className="text-muted-foreground">
          Deposit {formatMoney(deposit.amount, ctx)}:{' '}
          {BOOKING_DEPOSIT_STATUS_LABELS[deposit.status]}
          {deposit.status === 'PAID' &&
            ` · ${formatMoney(deposit.remaining, ctx)} left to use at the till`}
        </p>
      )}
    </div>
  );
}
