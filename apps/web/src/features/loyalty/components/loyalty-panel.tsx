'use client';

import { isMoney, type LoyaltyProgram } from '@salon/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { BenefitsNav } from '@/features/packages/components/benefits-nav';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import { useLoyaltyProgram, useUpdateLoyaltyProgram } from '../api/use-loyalty';

/**
 * The loyalty programme: clients earn points on what they pay for and spend
 * them at the till as a payment method ("Loyalty points").
 */
export function LoyaltyPanel() {
  const program = useLoyaltyProgram();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Packages & loyalty"
        description="Prepaid service packages, memberships and loyalty points."
      />
      <BenefitsNav />
      {program.isError ? (
        <QueryError error={program.error} onRetry={() => void program.refetch()} />
      ) : !program.data ? (
        <Skeleton className="h-72 w-full max-w-2xl" />
      ) : (
        <ProgramForm key={program.data.updatedAt ?? 'new'} program={program.data} />
      )}
    </div>
  );
}

function ProgramForm({ program }: { program: LoyaltyProgram }) {
  const ctx = useFormatContext();
  const canManage = usePermission('loyalty.manage');
  const save = useUpdateLoyaltyProgram();
  const [enabled, setEnabled] = useState(program.isEnabled);
  const [name, setName] = useState(program.name);
  const [spendPerPoint, setSpendPerPoint] = useState(program.spendPerPoint);
  const [pointValue, setPointValue] = useState(program.pointValue);
  const [minimum, setMinimum] = useState(String(program.minRedeemPoints));
  const [failure, setFailure] = useState<string | null>(null);

  const positive = (v: string) => isMoney(v) && Number(v) > 0;
  const valid =
    name.trim().length > 0 &&
    positive(spendPerPoint) &&
    positive(pointValue) &&
    /^\d+$/.test(minimum) &&
    Number(minimum) <= 1_000_000;
  const fmt = (v: string) => formatMoney(v, ctx);

  return (
    <Card className="max-w-2xl">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Loyalty points</CardTitle>
        <Badge variant={program.isEnabled ? 'success' : 'muted'}>
          {program.isEnabled ? 'On' : 'Off'}
        </Badge>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !canManage) return;
            setFailure(null);
            save.mutate(
              {
                isEnabled: enabled,
                name: name.trim(),
                spendPerPoint,
                pointValue,
                minRedeemPoints: Number(minimum),
              },
              {
                onSuccess: () => toast.success('Loyalty programme saved'),
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <fieldset disabled={!canManage} className="space-y-4">
            <div className="flex items-start gap-3">
              <Checkbox
                id="loyalty-enabled"
                checked={enabled}
                onCheckedChange={(checked) => setEnabled(checked === true)}
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor="loyalty-enabled">Clients earn and spend points</Label>
                <p className="text-xs text-muted-foreground">
                  Switched on, the till offers a &quot;Loyalty points&quot; payment method. Switched
                  off, points already earned are kept.
                </p>
              </div>
            </div>
            <FormField
              id="loyalty-name"
              label="Programme name"
              hint="Shown to staff and on receipts."
            >
              <Input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField id="loyalty-spend" label="Spend per point">
                <Input
                  inputMode="decimal"
                  value={spendPerPoint}
                  onChange={(e) => setSpendPerPoint(e.target.value.trim())}
                />
              </FormField>
              <FormField id="loyalty-value" label="A point is worth">
                <Input
                  inputMode="decimal"
                  value={pointValue}
                  onChange={(e) => setPointValue(e.target.value.trim())}
                />
              </FormField>
              <FormField id="loyalty-minimum" label="Spend from (points)">
                <Input
                  inputMode="numeric"
                  value={minimum}
                  onChange={(e) => setMinimum(e.target.value.trim())}
                />
              </FormField>
            </div>
            {valid && (
              <p className="rounded-lg bg-muted/60 p-3 text-sm">
                A client earns 1 point for every {fmt(spendPerPoint)} they pay (gift vouchers and
                what they pay with points don&apos;t earn). 100 points pay{' '}
                {fmt((Number(pointValue) * 100).toFixed(2))} off a bill
                {Number(minimum) > 0 && `, once they have at least ${minimum} points`}.
              </p>
            )}
          </fieldset>
          {failure && <FormAlert>{failure}</FormAlert>}
          {canManage && (
            <div className="flex justify-end">
              <Button type="submit" disabled={!valid || save.isPending}>
                {save.isPending && <Loader2 className="animate-spin" aria-hidden />}
                Save
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
