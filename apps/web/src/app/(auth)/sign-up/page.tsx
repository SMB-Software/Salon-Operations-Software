import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { SignUpForm } from '@/features/auth/components/sign-up-form';

export const metadata: Metadata = { title: 'Create an account' };

export default function SignUpPage() {
  return (
    <div className="space-y-8">
      <AuthHeading
        title="Create your account"
        description="We'll email you a link to confirm your address and finish setting up."
      />
      <SignUpForm />
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link
          href="/login"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
