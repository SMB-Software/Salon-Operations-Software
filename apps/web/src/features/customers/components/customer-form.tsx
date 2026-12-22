'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type Customer, formatPhone, GENDERS, SUPPORTED_LOCALES } from '@salon/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { type Control, Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { applyServerErrors } from '@/lib/form-errors';
import { useSessionStore } from '@/stores/session-store';
import { useCreateCustomer, useUpdateCustomer } from '../api/use-customers';

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const customerSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter the client’s name').max(150),
  // Any local or international format: the API normalises it to E.164.
  phone: optional(30),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email address')
    .transform((v) => v || null),
  gender: z.enum(['', ...GENDERS]).transform((v) => v || null),
  dateOfBirth: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Enter a valid date')
    .transform((v) => v || null),
  city: optional(100),
  allergies: optional(500),
  preferredLocale: z.string().transform((v) => v || null),
  consent: z.object({ sms: z.boolean(), whatsapp: z.boolean(), email: z.boolean() }),
  reminders: z.object({ sms: z.boolean(), whatsapp: z.boolean(), email: z.boolean() }),
});

type CustomerFormInput = z.input<typeof customerSchema>;

const GENDER_LABEL = { FEMALE: 'Female', MALE: 'Male', OTHER: 'Other' } as const;
const CONSENT_LABEL = { sms: 'SMS', whatsapp: 'WhatsApp', email: 'Email' } as const;
const LOCALE_LABEL = {
  'en-LK': 'English',
  'si-LK': 'සිංහල (Sinhala)',
  'ta-LK': 'தமிழ் (Tamil)',
} as const;

/** The tenant's country, for showing phone numbers in national format. */
export function usePhoneFormatter() {
  const country = useSessionStore((s) => s.me?.activeTenant?.countryCode ?? 'LK');
  return (phone: string | null) => (phone ? formatPhone(phone, country) : null);
}

/** Add or edit a client. `initialName` pre-fills a new client (from a search). */
export function CustomerDialog({
  open,
  customer,
  initialName,
  onClose,
  onSaved,
}: {
  open: boolean;
  customer?: Customer;
  initialName?: string;
  onClose: () => void;
  onSaved?: (customer: Customer) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        {open && (
          <CustomerForm
            key={customer?.id ?? 'new'}
            customer={customer}
            initialName={initialName}
            onClose={onClose}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CustomerForm({
  customer,
  initialName,
  onClose,
  onSaved,
}: {
  customer?: Customer;
  initialName?: string;
  onClose: () => void;
  onSaved?: (customer: Customer) => void;
}) {
  const create = useCreateCustomer();
  const update = useUpdateCustomer();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CustomerFormInput, unknown, z.output<typeof customerSchema>>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      fullName: customer?.fullName ?? initialName ?? '',
      phone: customer?.phone ?? '',
      email: customer?.email ?? '',
      gender: customer?.gender ?? '',
      dateOfBirth: customer?.dateOfBirth ?? '',
      city: customer?.city ?? '',
      allergies: customer?.allergies ?? '',
      preferredLocale: customer?.preferredLocale ?? '',
      consent: {
        sms: customer?.consent.sms ?? false,
        whatsapp: customer?.consent.whatsapp ?? false,
        email: customer?.consent.email ?? false,
      },
      reminders: {
        sms: customer?.reminders.sms ?? false,
        whatsapp: customer?.reminders.whatsapp ?? false,
        email: customer?.reminders.email ?? false,
      },
    },
  });

  const pending = create.isPending || update.isPending;
  const onSubmit = handleSubmit((values) => {
    const options = {
      onSuccess: (saved: Customer) => {
        toast.success(customer ? 'Client saved' : `${saved.fullName} added`);
        onSaved?.(saved);
        onClose();
      },
      onError: (error: Error) =>
        setFailure(
          applyServerErrors(error, setError, ['fullName', 'phone', 'email', 'dateOfBirth', 'city']),
        ),
    };
    if (customer) update.mutate({ id: customer.id, ...values }, options);
    else create.mutate(values, options);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{customer ? 'Edit client' : 'Add a client'}</DialogTitle>
        <DialogDescription>
          Only the name is required. Messages go only to channels the client agreed to: appointment
          messages and marketing are asked separately.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="customer-name" label="Full name" error={errors.fullName?.message}>
          <Input autoComplete="off" {...register('fullName')} />
        </FormField>
        <FormField
          id="customer-phone"
          label="Mobile"
          error={errors.phone?.message}
          hint="e.g. 077 123 4567"
        >
          <Input type="tel" inputMode="tel" {...register('phone')} />
        </FormField>
        <FormField id="customer-email" label="Email" error={errors.email?.message}>
          <Input type="email" {...register('email')} />
        </FormField>
        <FormField id="customer-gender" label="Gender">
          <NativeSelect {...register('gender')}>
            <option value="">Not given</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>
                {GENDER_LABEL[g]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="customer-dob" label="Date of birth" error={errors.dateOfBirth?.message}>
          <Input type="date" {...register('dateOfBirth')} />
        </FormField>
        <FormField id="customer-city" label="City" error={errors.city?.message}>
          <Input {...register('city')} />
        </FormField>
        <FormField
          id="customer-allergies"
          label="Allergies and sensitivities"
          className="sm:col-span-2"
          hint="Shown as an alert whenever this client is booked."
        >
          <Textarea rows={2} {...register('allergies')} />
        </FormField>
        <FormField
          id="customer-locale"
          label="Message language"
          hint="Confirmations, reminders and campaigns are written in this language."
        >
          <NativeSelect {...register('preferredLocale')}>
            <option value="">Business default</option>
            {SUPPORTED_LOCALES.map((l) => (
              <option key={l} value={l}>
                {LOCALE_LABEL[l]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      <ConsentFieldset
        control={control}
        group="reminders"
        legend="Appointment messages"
        hint="Confirmations, reminders and changes to bookings."
      />
      <ConsentFieldset
        control={control}
        group="consent"
        legend="Marketing consent"
        hint="Offers and news. Clients can opt out at any time (reply STOP, or the email link)."
      />
      {failure && <FormAlert>{failure}</FormAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {customer ? 'Save' : 'Add client'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function ConsentFieldset({
  control,
  group,
  legend,
  hint,
}: {
  control: Control<CustomerFormInput, unknown, z.output<typeof customerSchema>>;
  group: 'consent' | 'reminders';
  legend: string;
  hint: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <div className="flex flex-wrap gap-5">
        {(['sms', 'whatsapp', 'email'] as const).map((channel) => (
          <Controller
            key={channel}
            control={control}
            name={`${group}.${channel}`}
            render={({ field }) => (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${group}-${channel}`}
                  checked={field.value}
                  onCheckedChange={(v) => field.onChange(v === true)}
                />
                <Label htmlFor={`${group}-${channel}`} className="font-normal">
                  {CONSENT_LABEL[channel]}
                </Label>
              </div>
            )}
          />
        ))}
      </div>
    </fieldset>
  );
}
