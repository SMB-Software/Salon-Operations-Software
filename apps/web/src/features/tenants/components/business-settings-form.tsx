'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type BusinessSettings, SUPPORTED_LOCALES, type TenantProfile } from '@salon/shared';
import { Loader2 } from 'lucide-react';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { QueryError } from '@/components/shared/query-error';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { applyServerErrors } from '@/lib/form-errors';
import { useReloadMe } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  useBusinessSettings,
  useTenantProfile,
  useUpdateBusinessSettings,
  useUpdateTenantProfile,
} from '../api/use-tenants';
import { LOCALE_LABELS, phoneField } from '../schemas/tenant-schemas';

const nullable = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const profileSchema = z.object({
  name: z.string().trim().min(1, 'Enter the business name').max(150),
  legalName: nullable(200),
  countryCode: z.string().trim().toUpperCase().length(2, 'Two letters, e.g. LK'),
  currencyCode: z.string().trim().toUpperCase().length(3, 'Three letters, e.g. LKR'),
  timezone: z.string().trim().min(1),
  defaultLocale: z.enum(SUPPORTED_LOCALES),
});

const detailsSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email address')
    .transform((v) => v || null),
  phone: phoneField.transform((v) => v || null),
  website: z
    .string()
    .trim()
    .refine((v) => !v || /^https?:\/\/\S+$/.test(v), 'Start with https://')
    .transform((v) => v || null),
  addressLine1: nullable(200),
  addressLine2: nullable(200),
  city: nullable(100),
  region: nullable(100),
  postalCode: nullable(20),
  registrationNumber: nullable(50),
  taxRegistrationNumber: nullable(50),
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,10}$/, '1–10 letters, digits or dashes'),
  invoiceFooter: nullable(500),
  serviceChargeRate: z
    .string()
    .trim()
    .refine((v) => !v || (/^\d{1,3}(\.\d{1,4})?$/.test(v) && Number(v) <= 100), '0–100')
    .transform((v) => v || null),
  pricesIncludeTax: z.boolean(),
  weekStartsOn: z.coerce.number().int().min(1).max(7),
});

type ProfileInput = z.input<typeof profileSchema>;
type DetailsInput = z.input<typeof detailsSchema>;

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Settings → Business: the profile and business-wide details. */
export function BusinessSettingsForm() {
  const profile = useTenantProfile();
  const settings = useBusinessSettings();
  const canManage = usePermission('settings.manage');

  if (profile.isError || settings.isError) {
    return (
      <QueryError
        error={profile.error ?? settings.error}
        onRetry={() => {
          void profile.refetch();
          void settings.refetch();
        }}
      />
    );
  }
  if (!profile.data || !settings.data) {
    return <Skeleton className="h-96 w-full" />;
  }
  return (
    <div className="space-y-6">
      <ProfileCard profile={profile.data} readOnly={!canManage} />
      <DetailsCard settings={settings.data} readOnly={!canManage} />
    </div>
  );
}

function ProfileCard({ profile, readOnly }: { profile: TenantProfile; readOnly: boolean }) {
  const update = useUpdateTenantProfile();
  const reloadMe = useReloadMe();
  const toValues = (p: TenantProfile): ProfileInput => ({
    name: p.name,
    legalName: p.legalName ?? '',
    countryCode: p.countryCode,
    currencyCode: p.currencyCode,
    timezone: p.timezone,
    defaultLocale: p.defaultLocale as ProfileInput['defaultLocale'],
  });
  const form = useForm({ resolver: zodResolver(profileSchema), defaultValues: toValues(profile) });
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = form;
  useEffect(() => reset(toValues(profile)), [profile, reset]);

  const onSubmit = handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: async () => {
        toast.success('Business profile saved');
        await reloadMe(); // name, currency and time zone appear across the app
      },
      onError: (error) => {
        const message = applyServerErrors(error, setError, [
          'name',
          'legalName',
          'countryCode',
          'currencyCode',
          'timezone',
        ]);
        if (message) toast.error(message);
      },
    }),
  );

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>
            Address <span className="font-mono">{profile.slug}</span> is permanent.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
            <FormField id="name" label="Business name" error={errors.name?.message}>
              <Input {...register('name')} />
            </FormField>
            <FormField id="legalName" label="Registered name" error={errors.legalName?.message}>
              <Input {...register('legalName')} />
            </FormField>
            <FormField id="countryCode" label="Country" error={errors.countryCode?.message}>
              <Input maxLength={2} className="uppercase" {...register('countryCode')} />
            </FormField>
            <FormField id="currencyCode" label="Currency" error={errors.currencyCode?.message}>
              <Input maxLength={3} className="uppercase" {...register('currencyCode')} />
            </FormField>
            <FormField id="timezone" label="Time zone" error={errors.timezone?.message}>
              <Input {...register('timezone')} />
            </FormField>
            <Controller
              control={control}
              name="defaultLocale"
              render={({ field }) => (
                <FormField id="defaultLocale" label="Default language">
                  <Select value={field.value} onValueChange={field.onChange} disabled={readOnly}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORTED_LOCALES.map((locale) => (
                        <SelectItem key={locale} value={locale}>
                          {LOCALE_LABELS[locale]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              )}
            />
          </fieldset>
        </CardContent>
        {!readOnly && (
          <CardFooter className="justify-end">
            <Button type="submit" disabled={!isDirty || update.isPending}>
              {update.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save profile
            </Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}

function DetailsCard({ settings, readOnly }: { settings: BusinessSettings; readOnly: boolean }) {
  const update = useUpdateBusinessSettings();
  const toValues = (s: BusinessSettings): DetailsInput => ({
    email: s.email ?? '',
    phone: s.phone ?? '',
    website: s.website ?? '',
    addressLine1: s.addressLine1 ?? '',
    addressLine2: s.addressLine2 ?? '',
    city: s.city ?? '',
    region: s.region ?? '',
    postalCode: s.postalCode ?? '',
    registrationNumber: s.registrationNumber ?? '',
    taxRegistrationNumber: s.taxRegistrationNumber ?? '',
    invoicePrefix: s.invoicePrefix,
    invoiceFooter: s.invoiceFooter ?? '',
    serviceChargeRate: s.serviceChargeRate ? String(Number(s.serviceChargeRate)) : '',
    pricesIncludeTax: s.pricesIncludeTax,
    weekStartsOn: s.weekStartsOn,
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(detailsSchema), defaultValues: toValues(settings) });
  useEffect(() => reset(toValues(settings)), [settings, reset]);

  const onSubmit = handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: () => toast.success('Business details saved'),
      onError: (error) => {
        const message = applyServerErrors(error, setError, [
          'email',
          'phone',
          'website',
          'invoicePrefix',
          'serviceChargeRate',
        ]);
        if (message) toast.error(message);
      },
    }),
  );

  const text = (
    name: Exclude<keyof DetailsInput, 'pricesIncludeTax' | 'weekStartsOn'>,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <FormField id={name} label={label} error={errors[name]?.message}>
      <Input {...props} {...register(name)} />
    </FormField>
  );

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <CardTitle>Contact & invoicing</CardTitle>
          <CardDescription>
            Printed on invoices and receipts. Branches can override invoicing.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
            {text('email', 'Email', { type: 'email' })}
            {text('phone', 'Phone', { type: 'tel', placeholder: '+94112345678' })}
            {text('website', 'Website', { placeholder: 'https://' })}
            {text('registrationNumber', 'Registration number', { placeholder: 'PV 12345' })}
            {text('addressLine1', 'Address')}
            {text('addressLine2', 'Address line 2')}
            {text('city', 'City')}
            {text('region', 'Province / district')}
            {text('postalCode', 'Postal code')}
            {text('taxRegistrationNumber', 'Tax (VAT) number')}
            {text('invoicePrefix', 'Invoice prefix', { className: 'uppercase', maxLength: 10 })}
            {text('serviceChargeRate', 'Service charge (%)', {
              inputMode: 'decimal',
              placeholder: 'None',
            })}
            <FormField
              id="invoiceFooter"
              label="Invoice footer"
              error={errors.invoiceFooter?.message}
              className="sm:col-span-2"
            >
              <Textarea rows={2} {...register('invoiceFooter')} />
            </FormField>
            <Controller
              control={control}
              name="weekStartsOn"
              render={({ field }) => (
                <FormField id="weekStartsOn" label="Week starts on">
                  <Select
                    value={String(field.value)}
                    onValueChange={(v) => field.onChange(Number(v))}
                    disabled={readOnly}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEEKDAYS.map((day, i) => (
                        <SelectItem key={day} value={String(i + 1)}>
                          {day}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              )}
            />
            <Controller
              control={control}
              name="pricesIncludeTax"
              render={({ field }) => (
                <div className="flex items-center gap-2 self-end pb-2.5">
                  <Checkbox
                    id="pricesIncludeTax"
                    checked={field.value}
                    onCheckedChange={(v) => field.onChange(v === true)}
                    disabled={readOnly}
                  />
                  <Label htmlFor="pricesIncludeTax">Prices include tax</Label>
                </div>
              )}
            />
          </fieldset>
        </CardContent>
        {!readOnly && (
          <CardFooter className="justify-end">
            <Button type="submit" disabled={!isDirty || update.isPending}>
              {update.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save details
            </Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}
