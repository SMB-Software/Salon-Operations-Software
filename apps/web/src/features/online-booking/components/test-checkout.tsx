'use client';

import { FlaskConical, Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { FormAlert } from '@/components/shared/form-alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { errorMessage } from '@/lib/form-errors';
import { useTestPaymentNotice } from '../api/use-online-booking';

/**
 * The test payment gateway's pretend checkout (development and automated
 * tests only; the API refuses the test gateway in production). It reports
 * the outcome the way a real provider does, with a signed server notice,
 * then returns to the booking page.
 */
export function TestCheckout() {
  const params = useSearchParams();
  const notice = useTestPaymentNotice();
  const field = (name: string) => params.get(name) ?? '';
  const orderId = field('orderId');
  const amount = field('amount');
  const currency = field('currency');
  const returnUrl = field('returnUrl');
  const complete = Boolean(orderId && amount && currency && field('paid') && field('failed'));

  // Only back to our own app: the return URL comes from the query string.
  const goBack = (url: string) => {
    const target = new URL(url, window.location.origin);
    window.location.assign(target.origin === window.location.origin ? target.toString() : '/');
  };

  const report = (outcome: 'PAID' | 'FAILED') =>
    notice.mutate(
      {
        orderId,
        amount,
        currency,
        outcome,
        signature: field(outcome === 'PAID' ? 'paid' : 'failed'),
      },
      { onSuccess: () => goBack(returnUrl || '/') },
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FlaskConical className="size-5" aria-hidden />
          Test payment
        </CardTitle>
        <CardDescription>
          No money moves. This page stands in for the payment provider while testing.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!complete ? (
          <FormAlert>This checkout link is incomplete.</FormAlert>
        ) : (
          <>
            <dl className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">For</dt>
                <dd className="text-right">{field('description')}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Amount</dt>
                <dd className="font-medium tabular-nums">
                  {currency} {amount}
                </dd>
              </div>
            </dl>
            {notice.isError && <FormAlert>{errorMessage(notice.error)}</FormAlert>}
            <div className="flex flex-wrap gap-2">
              <Button disabled={notice.isPending} onClick={() => report('PAID')}>
                {notice.isPending && <Loader2 className="animate-spin" aria-hidden />}
                Pay {currency} {amount}
              </Button>
              <Button
                variant="outline"
                disabled={notice.isPending}
                onClick={() => report('FAILED')}
              >
                Decline the payment
              </Button>
              <Button
                variant="ghost"
                disabled={notice.isPending}
                onClick={() => goBack(field('cancelUrl') || returnUrl || '/')}
              >
                Go back without paying
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
