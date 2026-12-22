'use client';

import {
  BOOKING_DEPOSIT_STATUS_LABELS,
  formatBookingReference,
  ONLINE_BOOKING_STATUS_LABELS,
  type OnlineBookingStatus,
  type OnlineBookingView,
} from '@salon/shared';
import { CalendarX2, CheckCircle2, Loader2, MapPin, Phone } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/form-errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useBookingByToken, useCancelBookingByToken } from '../api/use-online-booking';
import { openCheckout } from '../lib/checkout';

const STATUS_TONE: Record<OnlineBookingStatus, 'success' | 'warning' | 'muted' | 'destructive'> = {
  CONFIRMED: 'success',
  PENDING_PAYMENT: 'warning',
  EXPIRED: 'muted',
  CANCELLED: 'destructive',
};

/**
 * The client's private page for their booking (/book/<slug>/booking?t=…):
 * the link in their confirmation. Shows the booking, the deposit still to
 * pay, and cancels within the business's policy.
 */
export function ManageBookingPage() {
  const params = useSearchParams();
  const token = params.get('t');
  const booking = useBookingByToken(token);

  if (!token || booking.isError) {
    return (
      <EmptyState
        icon={CalendarX2}
        title="Booking not found"
        description="This link is incomplete or no longer valid. Copy the whole link from your confirmation message."
      />
    );
  }
  if (booking.isPending) return <Skeleton className="h-96 w-full" />;
  return (
    <BookingDetails token={token} view={booking.data} justBooked={params.get('new') === '1'} />
  );
}

function BookingDetails({
  token,
  view,
  justBooked,
}: {
  token: string;
  view: OnlineBookingView;
  justBooked: boolean;
}) {
  const cancel = useCancelBookingByToken(token);
  const [confirming, setConfirming] = useState(false);
  const ctx = { locale: view.locale, currency: view.currencyCode, timeZone: view.branch.timezone };
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const when = (iso: string, options?: Intl.DateTimeFormatOptions) =>
    formatDateTime(iso, ctx, options);

  return (
    <div className="space-y-6">
      {justBooked && view.status === 'CONFIRMED' && (
        <FormAlert tone="success">
          You are booked. Keep this page’s link: it shows your booking and lets you cancel it.
        </FormAlert>
      )}
      {view.status === 'PENDING_PAYMENT' && view.payment && (
        <FormAlert tone="info">
          Your time is held until{' '}
          {view.holdExpiresAt ? when(view.holdExpiresAt, { timeStyle: 'short' }) : 'shortly'}. Pay
          the deposit to confirm it.
        </FormAlert>
      )}

      <Card>
        <CardHeader className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="font-display text-2xl">{view.businessName}</CardTitle>
            <Badge variant={STATUS_TONE[view.status]}>
              {ONLINE_BOOKING_STATUS_LABELS[view.status]}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Booking {formatBookingReference(view.reference)} for {view.customerName}
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-lg font-medium">
            {when(view.startsAt, { dateStyle: 'full', timeStyle: 'short' })}
          </p>
          <ul className="divide-y rounded-lg border text-sm">
            {view.services.map((s) => (
              <li key={`${s.name}-${s.startsAt}`} className="flex justify-between gap-3 p-3">
                <span>
                  <span className="font-medium">{s.name}</span>
                  <span className="text-muted-foreground"> with {s.staff}</span>
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {when(s.startsAt, { timeStyle: 'short' })} · {s.durationMinutes} min
                </span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Price</dt>
              <dd className="font-medium tabular-nums">{fmt(view.total)}</dd>
            </div>
            {view.deposit && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Deposit</dt>
                <dd className="font-medium tabular-nums">
                  {fmt(view.deposit.amount)} · {BOOKING_DEPOSIT_STATUS_LABELS[view.deposit.status]}
                </dd>
              </div>
            )}
          </dl>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden />
              {[view.branch.name, view.branch.addressLine1, view.branch.city]
                .filter(Boolean)
                .join(', ')}
            </span>
            {view.branch.phone && (
              <a
                href={`tel:${view.branch.phone}`}
                className="flex items-center gap-1.5 hover:underline"
              >
                <Phone className="size-4" aria-hidden />
                {view.branch.phone}
              </a>
            )}
          </div>
          {view.policy && <p className="text-xs text-muted-foreground">{view.policy}</p>}
          {cancel.isError && <FormAlert>{errorMessage(cancel.error)}</FormAlert>}
          {cancel.isSuccess && (
            <p className="flex items-center gap-2 text-sm font-medium">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              Your booking is cancelled.
              {view.deposit?.status === 'PAID' &&
                ' Your deposit stays with the salon: use it on your next visit or ask them for it back.'}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {view.payment && (
              <Button onClick={() => openCheckout(view.payment!)}>
                Pay the deposit ({view.deposit ? fmt(view.deposit.amount) : ''})
              </Button>
            )}
            {view.canCancel && (
              <Button
                variant="outline"
                onClick={() => setConfirming(true)}
                disabled={cancel.isPending}
              >
                {cancel.isPending && <Loader2 className="animate-spin" aria-hidden />}
                Cancel booking
              </Button>
            )}
          </div>
          {!view.canCancel && ['CONFIRMED', 'PENDING_PAYMENT'].includes(view.status) && (
            <p className="text-xs text-muted-foreground">
              Online cancellation closes {view.cancellationHours} hours before the appointment. To
              change it now, please call the salon.
            </p>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Cancel this booking?"
        description="The time goes back to the salon’s calendar."
        confirmLabel="Cancel booking"
        destructive
        onConfirm={() => {
          setConfirming(false);
          cancel.mutate();
        }}
      />
    </div>
  );
}
