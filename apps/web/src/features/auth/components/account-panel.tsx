'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { SUPPORTED_LOCALES } from '@salon/shared';
import { BadgeCheck, Loader2, MailWarning } from 'lucide-react';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api-client';
import { applyServerErrors, errorMessage } from '@/lib/form-errors';
import { useSessionStore } from '@/stores/session-store';
import { useChangePassword, useResendVerification, useUpdateProfile } from '../api/use-auth';
import { changePasswordSchema, type ChangePasswordValues } from '../schemas/login-schema';

const LANGUAGES: Record<string, string> = {
  'en-LK': 'English',
  'si-LK': 'සිංහල (Sinhala)',
  'ta-LK': 'தமிழ் (Tamil)',
};
const BUSINESS_DEFAULT = '__business__';

const profileSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter your name').max(150),
  phone: z
    .string()
    .trim()
    .regex(/^(\+[1-9]\d{6,14})?$/, 'Use international format, e.g. +94771234567')
    .transform((v) => v || null),
  preferredLocale: z.string().transform((v) => (v === BUSINESS_DEFAULT ? null : v)),
});

/** /account: your profile, language, email confirmation and password. */
export function AccountPanel() {
  const user = useSessionStore((s) => s.me?.user);
  if (!user) return null;
  return (
    <div className="grid max-w-3xl gap-6">
      <ProfileCard />
      <PasswordCard />
    </div>
  );
}

function ProfileCard() {
  const user = useSessionStore((s) => s.me!.user);
  const update = useUpdateProfile();
  const resend = useResendVerification();
  const toValues = () => ({
    fullName: user.fullName,
    phone: user.phone ?? '',
    preferredLocale: user.preferredLocale ?? BUSINESS_DEFAULT,
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(profileSchema), defaultValues: toValues() });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when the saved profile changes
  useEffect(() => reset(toValues()), [user, reset]);

  const onSubmit = handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: () => toast.success('Profile saved'),
      onError: (error) => {
        const message = applyServerErrors(error, setError, ['fullName', 'phone']);
        if (message) toast.error(message);
      },
    }),
  );

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-2">
            {user.email}
            {user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-success">
                <BadgeCheck className="size-4" aria-hidden /> Confirmed
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-warning-foreground">
                <MailWarning className="size-4" aria-hidden /> Not confirmed ·{' '}
                <button
                  type="button"
                  className="underline underline-offset-4"
                  disabled={resend.isPending || resend.isSuccess}
                  onClick={() => resend.mutate()}
                >
                  {resend.isSuccess ? 'link sent' : 'send link'}
                </button>
              </span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="fullName" label="Name" error={errors.fullName?.message}>
            <Input autoComplete="name" {...register('fullName')} />
          </FormField>
          <FormField id="phone" label="Mobile" error={errors.phone?.message}>
            <Input
              type="tel"
              autoComplete="tel"
              placeholder="+94771234567"
              {...register('phone')}
            />
          </FormField>
          <Controller
            control={control}
            name="preferredLocale"
            render={({ field }) => (
              <FormField id="preferredLocale" label="Language">
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={BUSINESS_DEFAULT}>Business default</SelectItem>
                    {SUPPORTED_LOCALES.map((locale) => (
                      <SelectItem key={locale} value={locale}>
                        {LANGUAGES[locale]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}
          />
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={!isDirty || update.isPending}>
            {update.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Save profile
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const change = useChangePassword();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirm: '' },
  });

  const onSubmit = handleSubmit(({ currentPassword, newPassword }) =>
    change.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: () => {
          reset();
          toast.success('Password changed. Your other devices were signed out.');
        },
        onError: (error) => {
          if (error instanceof ApiError && error.reason === 'WRONG_PASSWORD') {
            setError('currentPassword', { message: error.message });
          } else if (error instanceof ApiError && error.reason === 'WEAK_PASSWORD') {
            setError('newPassword', { message: error.message });
          }
        },
      },
    ),
  );

  const known =
    change.error instanceof ApiError &&
    ['WRONG_PASSWORD', 'WEAK_PASSWORD'].includes(change.error.reason ?? '');

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Changing it signs you out on your other devices.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <FormField
            id="currentPassword"
            label="Current password"
            error={errors.currentPassword?.message}
          >
            <Input
              type="password"
              autoComplete="current-password"
              {...register('currentPassword')}
            />
          </FormField>
          <FormField id="newPassword" label="New password" error={errors.newPassword?.message}>
            <Input type="password" autoComplete="new-password" {...register('newPassword')} />
          </FormField>
          <FormField id="confirm" label="Repeat new password" error={errors.confirm?.message}>
            <Input type="password" autoComplete="new-password" {...register('confirm')} />
          </FormField>
          {change.error && !known && (
            <FormAlert className="sm:col-span-3">{errorMessage(change.error)}</FormAlert>
          )}
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={change.isPending}>
            {change.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Change password
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
