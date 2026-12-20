'use client';

import {
  isRate,
  MANUAL_PAYMENT_METHOD_TYPES,
  type PaymentMethod,
  type PaymentMethodType,
  type TaxRate,
} from '@salon/shared';
import { Loader2, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/form-errors';
import { usePermission } from '@/stores/session-store';
import {
  useCreatePaymentMethod,
  useCreateTaxRate,
  usePaymentMethods,
  useTaxRates,
  useUpdatePaymentMethod,
  useUpdateTaxRate,
} from '../api/use-sales';
import { METHOD_TYPE_LABEL } from './sales-badges';

/**
 * Sales settings: taxes (applied in order, business-wide) and payment
 * methods. Service charge, tax-inclusive prices and the invoice prefix are
 * business settings. Changes apply to new invoices only.
 */
export function SalesSettingsPanel() {
  const canManage = usePermission('settings.manage');
  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales"
        description="Taxes and payment methods. Issued invoices keep the figures they were issued with."
      />
      <p className="text-sm text-muted-foreground">
        Service charge, tax-inclusive pricing and the invoice prefix are under{' '}
        <Link href="/settings/business" className="font-medium text-foreground underline">
          Business
        </Link>
        .
      </p>
      <TaxRatesCard canManage={canManage} />
      <PaymentMethodsCard canManage={canManage} />
    </div>
  );
}

function TaxRatesCard({ canManage }: { canManage: boolean }) {
  const rates = useTaxRates();
  const create = useCreateTaxRate();
  const update = useUpdateTaxRate();
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = name.trim().length > 0 && isRate(rate);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Taxes</CardTitle>
        <CardDescription>
          Applied in this order to services and items (not to gift vouchers), on the price plus
          service charge.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rates.isError ? (
          <QueryError error={rates.error} onRetry={() => void rates.refetch()} />
        ) : !rates.data ? (
          <Skeleton className="h-24 w-full" />
        ) : rates.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No taxes: invoices carry no tax.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {rates.data.map((t: TaxRate) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-sm">
                  <span className="font-medium">{t.name}</span> {Number(t.rate)}%
                  {!t.isActive && (
                    <Badge variant="muted" className="ml-2">
                      Off
                    </Badge>
                  )}
                </span>
                {canManage && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={update.isPending}
                    onClick={() =>
                      update.mutate(
                        { id: t.id, isActive: !t.isActive },
                        { onError: (error) => toast.error(errorMessage(error)) },
                      )
                    }
                  >
                    {t.isActive ? 'Turn off' : 'Turn on'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid) return;
              create.mutate(
                { name: name.trim(), rate, sortOrder: rates.data?.length ?? 0 },
                {
                  onSuccess: () => {
                    toast.success('Tax added');
                    setName('');
                    setRate('');
                    setFailure(null);
                  },
                  onError: (error) => setFailure(errorMessage(error)),
                },
              );
            }}
          >
            <FormField id="tax-name" label="Name" hint="E.g. VAT or SSCL">
              <Input maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <FormField id="tax-rate" label="Rate %">
              <Input
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value.trim())}
              />
            </FormField>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Plus aria-hidden />
              )}
              Add tax
            </Button>
          </form>
        )}
        {failure && <FormAlert>{failure}</FormAlert>}
      </CardContent>
    </Card>
  );
}

function PaymentMethodsCard({ canManage }: { canManage: boolean }) {
  const methods = usePaymentMethods();
  const create = useCreatePaymentMethod();
  const update = useUpdatePaymentMethod();
  const [name, setName] = useState('');
  const [type, setType] = useState<PaymentMethodType>('CARD');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = name.trim().length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Payment methods</CardTitle>
        <CardDescription>
          What the till offers. Cash needs an open cash drawer; gift vouchers need a voucher code.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {methods.isError ? (
          <QueryError error={methods.error} onRetry={() => void methods.refetch()} />
        ) : !methods.data ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <ul className="divide-y rounded-lg border">
            {methods.data.map((m: PaymentMethod) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-sm">
                  <span className="font-medium">{m.name}</span>{' '}
                  <span className="text-muted-foreground">{METHOD_TYPE_LABEL[m.type]}</span>
                  {!m.isActive && (
                    <Badge variant="muted" className="ml-2">
                      Off
                    </Badge>
                  )}
                </span>
                {canManage && m.type === 'LOYALTY_POINTS' && (
                  <span className="text-xs text-muted-foreground">
                    Follows the loyalty programme
                  </span>
                )}
                {canManage && m.type !== 'LOYALTY_POINTS' && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={update.isPending}
                    onClick={() =>
                      update.mutate(
                        { id: m.id, isActive: !m.isActive },
                        { onError: (error) => toast.error(errorMessage(error)) },
                      )
                    }
                  >
                    {m.isActive ? 'Turn off' : 'Turn on'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid) return;
              create.mutate(
                { name: name.trim(), type },
                {
                  onSuccess: () => {
                    toast.success('Payment method added');
                    setName('');
                    setFailure(null);
                  },
                  onError: (error) => setFailure(errorMessage(error)),
                },
              );
            }}
          >
            <FormField id="method-name" label="Name" hint="E.g. Visa / Master, LankaQR">
              <Input maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <FormField id="method-type" label="Kind">
              <NativeSelect
                value={type}
                onChange={(e) => setType(e.target.value as PaymentMethodType)}
              >
                {MANUAL_PAYMENT_METHOD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {METHOD_TYPE_LABEL[t]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Plus aria-hidden />
              )}
              Add method
            </Button>
          </form>
        )}
        {failure && <FormAlert>{failure}</FormAlert>}
      </CardContent>
    </Card>
  );
}
