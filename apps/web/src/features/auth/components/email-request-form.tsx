'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { UseMutationResult } from '@tanstack/react-query';
import type { AcceptedResponse } from '@salon/shared';
import { Loader2, MailCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/form-errors';
import { emailSchema, type EmailValues } from '../schemas/login-schema';

interface EmailRequestFormProps {
  mutation: UseMutationResult<AcceptedResponse, Error, { email: string }>;
  submitLabel: string;
}

/**
 * One email field that asks the API to send a link (sign-up, password
 * reset). The API answers the same whether or not an account exists, and so
 * does this form.
 */
export function EmailRequestForm({ mutation, submitLabel }: EmailRequestFormProps) {
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<EmailValues>({ resolver: zodResolver(emailSchema), defaultValues: { email: '' } });

  if (mutation.isSuccess) {
    return (
      <FormAlert tone="success">
        <p className="font-medium">Check your inbox</p>
        <p>
          If {getValues('email')} can receive email from us, a link is on its way. It expires soon,
          so use it today.
        </p>
      </FormAlert>
    );
  }

  return (
    <form
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
      noValidate
      className="space-y-5"
    >
      <FormField id="email" label="Email" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@yoursalon.lk"
          {...register('email')}
        />
      </FormField>
      {mutation.error && <FormAlert>{errorMessage(mutation.error)}</FormAlert>}
      <Button type="submit" className="w-full" size="lg" disabled={mutation.isPending}>
        {mutation.isPending ? (
          <Loader2 className="animate-spin" aria-hidden />
        ) : (
          <MailCheck aria-hidden />
        )}
        {submitLabel}
      </Button>
    </form>
  );
}
