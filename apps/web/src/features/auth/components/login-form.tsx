'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api-client';
import { errorMessage } from '@/lib/form-errors';
import { useSignIn } from '../api/use-auth';
import { loginSchema, type LoginValues } from '../schemas/login-schema';

/**
 * Email + password sign-in. On success the session store is updated and
 * RedirectWhenSignedIn (on the page) navigates; this form doesn't.
 */
export function LoginForm() {
  const signIn = useSignIn();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit((values) => signIn.mutate(values));
  const failure =
    signIn.error instanceof ApiError && signIn.error.status === 429
      ? 'Too many attempts. Please wait a minute and try again.'
      : signIn.error
        ? errorMessage(signIn.error)
        : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormField id="email" label="Email" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@yoursalon.lk"
          {...register('email')}
        />
      </FormField>

      <FormField
        id="password"
        label="Password"
        error={errors.password?.message}
        aside={
          <Link
            href="/forgot-password"
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Forgot password?
          </Link>
        }
      >
        <Input type="password" autoComplete="current-password" {...register('password')} />
      </FormField>

      {failure && <FormAlert>{failure}</FormAlert>}

      <Button type="submit" className="w-full" size="lg" disabled={signIn.isPending}>
        {signIn.isPending && <Loader2 className="animate-spin" aria-hidden />}
        Sign in
      </Button>
    </form>
  );
}
