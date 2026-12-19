import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { VerifyEmail } from '@/features/auth/components/token-forms';

export const metadata: Metadata = { title: 'Confirm your email' };

export default function VerifyEmailPage() {
  return (
    <div className="space-y-8">
      <AuthHeading title="Confirm your email" />
      <Suspense>
        <VerifyEmail />
      </Suspense>
    </div>
  );
}
