import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { AcceptInvite } from '@/features/auth/components/token-forms';

export const metadata: Metadata = { title: 'Accept invitation' };

export default function AcceptInvitePage() {
  return (
    <div className="space-y-8">
      <AuthHeading title="Join your team" />
      <Suspense>
        <AcceptInvite />
      </Suspense>
    </div>
  );
}
