import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { CompleteSignUpForm } from '@/features/auth/components/token-forms';

export const metadata: Metadata = { title: 'Finish creating your account' };

export default function CompleteSignUpPage() {
  return (
    <div className="space-y-8">
      <AuthHeading title="Almost there" description="Tell us your name and choose a password." />
      <Suspense>
        <CompleteSignUpForm />
      </Suspense>
    </div>
  );
}
