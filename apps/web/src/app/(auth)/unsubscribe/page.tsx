import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { UnsubscribeForm } from '@/features/notifications/components/unsubscribe-form';

export const metadata: Metadata = { title: 'Unsubscribe', robots: { index: false } };

export default function UnsubscribePage() {
  return (
    <div className="space-y-8">
      <AuthHeading title="Unsubscribe" />
      <Suspense>
        <UnsubscribeForm />
      </Suspense>
    </div>
  );
}
