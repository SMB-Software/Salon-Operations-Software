import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { LoginForm } from '@/features/auth/components/login-form';
import { SignInRedirect } from '@/features/auth/components/token-forms';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <div className="space-y-8">
      <AuthHeading title="Welcome back" description="Sign in to manage your business." />
      <Suspense>
        <SignInRedirect />
      </Suspense>
      <LoginForm />
      <p className="text-center text-sm text-muted-foreground">
        New here?{' '}
        <Link
          href="/sign-up"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}
