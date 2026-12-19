'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api-client';
import { applyServerErrors, errorMessage } from '@/lib/form-errors';
import {
  useAcceptInvite,
  useCompleteSignUp,
  useInvitePreview,
  useResetPassword,
  useVerifyEmail,
} from '../api/use-auth';
import {
  completeSignUpSchema,
  type CompleteSignUpValues,
  newPasswordField,
  resetPasswordSchema,
  type ResetPasswordValues,
} from '../schemas/login-schema';
import { RedirectWhenSignedIn } from './session-guard';

/** The `?token=` of an emailed link (read inside a Suspense boundary). */
function useLinkToken(): string | null {
  const token = useSearchParams().get('token');
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function InvalidLink({ what, retryHref }: { what: string; retryHref: string }) {
  return (
    <FormAlert>
      <p className="font-medium">This {what} link is invalid or has expired.</p>
      <p>
        <Link href={retryHref} className="underline underline-offset-4">
          Request a new one
        </Link>
        .
      </p>
    </FormAlert>
  );
}

const isInvalidToken = (error: unknown) =>
  error instanceof ApiError && error.reason === 'INVALID_TOKEN';

// --- Sign-up completion -------------------------------------------------------

export function CompleteSignUpForm() {
  const token = useLinkToken();
  const complete = useCompleteSignUp();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CompleteSignUpValues>({
    resolver: zodResolver(completeSignUpSchema),
    defaultValues: { fullName: '', password: '' },
  });

  if (!token || isInvalidToken(complete.error)) {
    return <InvalidLink what="sign-up" retryHref="/sign-up" />;
  }

  const onSubmit = handleSubmit((values) => {
    setFailure(null);
    complete.mutate(
      { token, ...values },
      {
        onError: (error) => {
          if (error instanceof ApiError && error.reason === 'WEAK_PASSWORD') {
            setError('password', { message: error.message });
          } else {
            setFailure(applyServerErrors(error, setError, ['fullName', 'password']));
          }
        },
      },
    );
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <RedirectWhenSignedIn />
      <FormField id="fullName" label="Your name" error={errors.fullName?.message}>
        <Input autoComplete="name" {...register('fullName')} />
      </FormField>
      <FormField
        id="password"
        label="Choose a password"
        error={errors.password?.message}
        hint="At least 10 characters. A short phrase is easy to remember."
      >
        <Input type="password" autoComplete="new-password" {...register('password')} />
      </FormField>
      {failure && <FormAlert>{failure}</FormAlert>}
      <Button type="submit" className="w-full" size="lg" disabled={complete.isPending}>
        {complete.isPending && <Loader2 className="animate-spin" aria-hidden />}
        Create account
      </Button>
    </form>
  );
}

// --- Password reset -----------------------------------------------------------

export function ResetPasswordForm() {
  const token = useLinkToken();
  const reset = useResetPassword();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirm: '' },
  });

  if (!token || isInvalidToken(reset.error)) {
    return <InvalidLink what="password reset" retryHref="/forgot-password" />;
  }
  if (reset.isSuccess) {
    return (
      <FormAlert tone="success">
        <p className="font-medium">Your password has been changed.</p>
        <p>
          You were signed out on every device.{' '}
          <Link href="/login" className="underline underline-offset-4">
            Sign in
          </Link>{' '}
          with your new password.
        </p>
      </FormAlert>
    );
  }

  const onSubmit = handleSubmit(({ password }) =>
    reset.mutate(
      { token, password },
      {
        onError: (error) => {
          if (error instanceof ApiError && error.reason === 'WEAK_PASSWORD') {
            setError('password', { message: error.message });
          }
        },
      },
    ),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormField id="password" label="New password" error={errors.password?.message}>
        <Input type="password" autoComplete="new-password" {...register('password')} />
      </FormField>
      <FormField id="confirm" label="Repeat the new password" error={errors.confirm?.message}>
        <Input type="password" autoComplete="new-password" {...register('confirm')} />
      </FormField>
      {reset.error &&
        !(reset.error instanceof ApiError && reset.error.reason === 'WEAK_PASSWORD') && (
          <FormAlert>{errorMessage(reset.error)}</FormAlert>
        )}
      <Button type="submit" className="w-full" size="lg" disabled={reset.isPending}>
        {reset.isPending && <Loader2 className="animate-spin" aria-hidden />}
        Change password
      </Button>
    </form>
  );
}

// --- Email verification -------------------------------------------------------

export function VerifyEmail() {
  const token = useLinkToken();
  const verify = useVerifyEmail();
  const started = useRef(false);

  useEffect(() => {
    // Once per page view (Strict Mode runs effects twice in development).
    if (token && !started.current) {
      started.current = true;
      verify.mutate(token);
    }
  }, [token, verify]);

  if (!token || verify.isError) {
    return <InvalidLink what="confirmation" retryHref="/account" />;
  }
  if (!verify.isSuccess) {
    return (
      <p role="status" className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Confirming your email address…
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <FormAlert tone="success">Your email address is confirmed.</FormAlert>
      <Button asChild className="w-full">
        <Link href="/dashboard">Continue</Link>
      </Button>
    </div>
  );
}

// --- Invitations --------------------------------------------------------------

export function AcceptInvite() {
  const token = useLinkToken();
  const preview = useInvitePreview(token);
  const accept = useAcceptInvite();
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  if (!token || preview.isError || isInvalidToken(accept.error)) {
    return (
      <FormAlert>
        <p className="font-medium">This invitation is invalid or has expired.</p>
        <p>Ask the person who invited you to send a new one.</p>
      </FormAlert>
    );
  }
  if (preview.isPending) {
    return (
      <p role="status" className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Checking your invitation…
      </p>
    );
  }

  const invite = preview.data;
  if (accept.isSuccess && !accept.data.auth) {
    return (
      <div className="space-y-4">
        <FormAlert tone="success">
          You joined {accept.data.tenantName}. Sign in with your existing password to start.
        </FormAlert>
        <Button asChild className="w-full">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (invite.requiresPassword) {
      const check = newPasswordField.safeParse(password);
      if (!check.success) {
        setPasswordError(check.error.issues[0]?.message ?? 'Choose a password');
        return;
      }
    }
    setPasswordError(null);
    accept.mutate(
      { token, ...(invite.requiresPassword ? { password } : {}) },
      {
        onError: (error) => {
          if (error instanceof ApiError && error.reason === 'WEAK_PASSWORD') {
            setPasswordError(error.message);
          }
        },
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <RedirectWhenSignedIn />
      <div className="rounded-md border bg-muted/40 p-4 text-sm">
        <p>
          <span className="font-medium">{invite.fullName}</span>, you&apos;re invited to join{' '}
          <span className="font-medium">{invite.tenantName}</span>.
        </p>
        <p className="text-muted-foreground">{invite.email}</p>
      </div>
      {invite.requiresPassword ? (
        <FormField
          id="password"
          label="Choose a password"
          error={passwordError ?? undefined}
          hint="At least 10 characters."
        >
          <Input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </FormField>
      ) : (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          You already have an account. Accept, then sign in with your usual password.
        </p>
      )}
      {accept.error && !passwordError && <FormAlert>{errorMessage(accept.error)}</FormAlert>}
      <Button type="submit" className="w-full" size="lg" disabled={accept.isPending}>
        {accept.isPending && <Loader2 className="animate-spin" aria-hidden />}
        Accept invitation
      </Button>
    </form>
  );
}

// --- Sign-in page wrapper (reads ?next=) ----------------------------------------

export function SignInRedirect() {
  return <RedirectWhenSignedIn next={useSearchParams().get('next')} />;
}
