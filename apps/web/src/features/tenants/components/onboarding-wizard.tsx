'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { SUPPORTED_LOCALES } from '@salon/shared';
import { ArrowLeft, ArrowRight, Loader2, Store } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api-client';
import { errorMessage } from '@/lib/form-errors';
import { useSwitchTenant } from '@/lib/session';
import { useSessionStore } from '@/stores/session-store';
import { useCreateTenant, useOnboardingDefaults, useResendVerification } from '../api/use-tenants';
import {
  type BranchStepValues,
  branchStepSchema,
  type BusinessStepValues,
  businessStepSchema,
  LOCALE_LABELS,
  suggestBranchCode,
} from '../schemas/tenant-schemas';

/**
 * Two steps: the business, then its first branch. One request creates both
 * (with roles and your owner membership); then we switch into the business.
 */
export function OnboardingWizard() {
  const [step, setStep] = useState<1 | 2>(1);
  const [business, setBusiness] = useState<BusinessStepValues | null>(null);
  const emailVerified = useSessionStore((s) => s.me?.user.emailVerified ?? false);

  return (
    <div className="space-y-6">
      <ol className="flex items-center gap-3 text-sm" aria-label="Progress">
        {(['Your business', 'First branch'] as const).map((label, i) => (
          <li
            key={label}
            aria-current={step === i + 1 ? 'step' : undefined}
            className="flex items-center gap-2"
          >
            <span
              className={
                step >= i + 1
                  ? 'flex size-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground'
                  : 'flex size-6 items-center justify-center rounded-full border text-xs text-muted-foreground'
              }
            >
              {i + 1}
            </span>
            <span className={step === i + 1 ? 'font-medium' : 'text-muted-foreground'}>
              {label}
            </span>
          </li>
        ))}
      </ol>

      {!emailVerified && <VerifyEmailNotice />}

      {step === 1 ? (
        <BusinessStep
          initial={business}
          onNext={(values) => {
            setBusiness(values);
            setStep(2);
          }}
        />
      ) : (
        <BranchStep business={business!} onBack={() => setStep(1)} />
      )}
    </div>
  );
}

function VerifyEmailNotice() {
  const resend = useResendVerification();
  return (
    <FormAlert tone="info">
      <p>Confirm your email address before creating a business: open the link we emailed you.</p>
      {resend.isSuccess ? (
        <p className="font-medium">Sent. Check your inbox.</p>
      ) : (
        <button
          type="button"
          className="font-medium underline underline-offset-4"
          disabled={resend.isPending}
          onClick={() => resend.mutate()}
        >
          Send the link again
        </button>
      )}
    </FormAlert>
  );
}

function BusinessStep({
  initial,
  onNext,
}: {
  initial: BusinessStepValues | null;
  onNext: (values: BusinessStepValues) => void;
}) {
  const defaults = useOnboardingDefaults();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(businessStepSchema),
    defaultValues: initial ?? {
      name: '',
      legalName: '',
      countryCode: 'LK',
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      defaultLocale: 'en-LK' as const,
    },
  });

  // Platform defaults arrive once; keep anything the user already typed.
  useEffect(() => {
    if (!defaults.data || initial) return;
    reset((values) => ({
      ...values,
      countryCode: defaults.data.countryCode,
      currencyCode: defaults.data.currencyCode,
      timezone: defaults.data.timezone,
      defaultLocale: SUPPORTED_LOCALES.includes(defaults.data.defaultLocale as never)
        ? (defaults.data.defaultLocale as BusinessStepValues['defaultLocale'])
        : values.defaultLocale,
    }));
  }, [defaults.data, initial, reset]);

  return (
    <form onSubmit={handleSubmit(onNext)} noValidate className="space-y-5">
      <FormField id="name" label="Business name" error={errors.name?.message}>
        <Input
          autoComplete="organization"
          placeholder="Lotus Hair & Beauty"
          {...register('name')}
        />
      </FormField>
      <FormField
        id="legalName"
        label="Registered name (optional)"
        hint="As on your business registration, for invoices."
        error={errors.legalName?.message}
      >
        <Input placeholder="Lotus Hair & Beauty (Pvt) Ltd" {...register('legalName')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="countryCode" label="Country" error={errors.countryCode?.message}>
          <Input maxLength={2} className="uppercase" {...register('countryCode')} />
        </FormField>
        <FormField id="currencyCode" label="Currency" error={errors.currencyCode?.message}>
          <Input maxLength={3} className="uppercase" {...register('currencyCode')} />
        </FormField>
        <FormField id="timezone" label="Time zone" error={errors.timezone?.message}>
          <Input {...register('timezone')} />
        </FormField>
      </div>
      <Controller
        control={control}
        name="defaultLocale"
        render={({ field }) => (
          <FormField id="defaultLocale" label="Language for your team">
            <Select value={field.value} onValueChange={field.onChange}>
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
      <div className="flex justify-end">
        <Button type="submit">
          Next
          <ArrowRight aria-hidden />
        </Button>
      </div>
    </form>
  );
}

function BranchStep({ business, onBack }: { business: BusinessStepValues; onBack: () => void }) {
  const router = useRouter();
  const create = useCreateTenant();
  const switchTenant = useSwitchTenant();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    getFieldState,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(branchStepSchema),
    defaultValues: { name: 'Main branch', code: 'MAIN', city: '', phone: '' },
  });

  const pending = create.isPending || switchTenant.isPending;

  const onSubmit = handleSubmit(async (branch: BranchStepValues) => {
    setFailure(null);
    try {
      const tenant = await create.mutateAsync({ business, branch });
      await switchTenant.mutateAsync(tenant.id);
      router.replace('/dashboard');
    } catch (error) {
      if (error instanceof ApiError && error.reason === 'EMAIL_NOT_VERIFIED') {
        setFailure('Confirm your email address first: open the link we emailed you.');
      } else {
        setFailure(errorMessage(error));
      }
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Store className="size-4" aria-hidden />
        Where does {business.name} work? You can add more branches later.
      </p>
      <FormField id="branchName" label="Branch name" error={errors.name?.message}>
        <Input
          {...register('name', {
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
              if (!getFieldState('code').isDirty)
                setValue('code', suggestBranchCode(e.target.value));
            },
          })}
        />
      </FormField>
      <FormField
        id="branchCode"
        label="Branch code"
        hint="Short, unique and permanent; appears on receipts."
        error={errors.code?.message}
      >
        <Input className="uppercase" maxLength={16} {...register('code')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="city" label="City (optional)" error={errors.city?.message}>
          <Input autoComplete="address-level2" {...register('city')} />
        </FormField>
        <FormField id="phone" label="Phone (optional)" error={errors.phone?.message}>
          <Input type="tel" placeholder="+94112345678" {...register('phone')} />
        </FormField>
      </div>
      {failure && <FormAlert>{failure}</FormAlert>}
      <div className="flex justify-between">
        <Button type="button" variant="ghost" onClick={onBack} disabled={pending}>
          <ArrowLeft aria-hidden />
          Back
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Create business
        </Button>
      </div>
    </form>
  );
}
