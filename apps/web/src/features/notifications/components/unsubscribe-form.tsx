'use client';

import { MESSAGE_CHANNEL_LABELS } from '@salon/shared';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { FormAlert } from '@/components/shared/form-alert';
import { Button } from '@/components/ui/button';
import { useUnsubscribe } from '../api/use-notifications';

/**
 * The page behind the link in marketing emails. Asks for a click before
 * acting (mail scanners open links) and works without signing in.
 */
export function UnsubscribeForm() {
  const token = useSearchParams().get('token');
  const unsubscribe = useUnsubscribe();

  if (!token) {
    return (
      <FormAlert>
        This unsubscribe link is incomplete. Copy the whole link from the email.
      </FormAlert>
    );
  }
  if (unsubscribe.isSuccess) {
    return (
      <div className="space-y-3">
        <p className="flex items-center gap-2 font-medium">
          <CheckCircle2 className="size-5 text-success" aria-hidden />
          You are unsubscribed.
        </p>
        <p className="text-sm text-muted-foreground">
          You will get no more offers or news by{' '}
          {MESSAGE_CHANNEL_LABELS[unsubscribe.data.channel].toLowerCase()} from this business.
          Messages about your own appointments are not affected.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Stop receiving offers and news from this business. Messages about your own appointments are
        not affected.
      </p>
      {unsubscribe.isError && (
        <FormAlert>
          This unsubscribe link is not valid. Copy the whole link from the email.
        </FormAlert>
      )}
      <Button
        className="w-full"
        disabled={unsubscribe.isPending}
        onClick={() => unsubscribe.mutate(token)}
      >
        {unsubscribe.isPending && <Loader2 className="animate-spin" aria-hidden />}
        Unsubscribe
      </Button>
    </div>
  );
}
