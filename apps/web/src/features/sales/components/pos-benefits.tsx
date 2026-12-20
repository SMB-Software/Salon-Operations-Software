'use client';

import {
  type CustomerMembership,
  type CustomerPackage,
  type CustomerPackageItem,
  compareMoney,
  type LoyaltyProgram,
  pointsValue,
} from '@salon/shared';
import { Crown, Gift, Sparkles } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLoyaltyAccount, useLoyaltyProgram } from '@/features/loyalty/api/use-loyalty';
import {
  useCustomerMemberships,
  useMembershipPlans,
} from '@/features/memberships/api/use-memberships';
import { useCustomerPackages, usePackages } from '@/features/packages/api/use-packages';
import { percent, sessions } from '@/features/packages/components/benefit-badges';
import { formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { type Cart, type CartLine, sessionsInCart } from '../lib/cart';

export interface PointsContext {
  balance: number;
  pointValue: string;
  minRedeemPoints: number;
}

export interface ClientBenefits {
  /** Packages with sessions that can be used today. */
  packages: CustomerPackage[] | undefined;
  packagesError: unknown;
  /** The membership whose discount applies (the best rate when several are current). */
  membership: CustomerMembership | null;
  /** Null when the programme is off or there is no client. */
  points: PointsContext | null;
  program: LoyaltyProgram | undefined;
}

/**
 * What the chosen client holds at the till: usable package sessions, the
 * current membership (its discount prices the cart) and loyalty points (a
 * payment method). The API re-checks all of it on checkout.
 */
export function useClientBenefits(customerId: string | null): ClientBenefits {
  const enabled = Boolean(customerId);
  const packages = useCustomerPackages(
    { customerId: customerId ?? undefined, usable: true, pageSize: 50 },
    { enabled },
  );
  const memberships = useCustomerMemberships(
    { customerId: customerId ?? undefined, current: true, pageSize: 10 },
    { enabled },
  );
  const program = useLoyaltyProgram();
  const account = useLoyaltyAccount(customerId, { enabled: program.data?.isEnabled === true });

  const current = enabled ? (memberships.data?.items ?? []) : [];
  const membership = current.reduce<CustomerMembership | null>(
    (best, m) => (!best || compareMoney(m.discountRate, best.discountRate) > 0 ? m : best),
    null,
  );
  return {
    packages: enabled ? packages.data?.items : [],
    packagesError: packages.error,
    membership: membership && compareMoney(membership.discountRate, '0') > 0 ? membership : null,
    points:
      enabled && program.data?.isEnabled && account.data
        ? {
            balance: account.data.balance,
            pointValue: program.data.pointValue,
            minRedeemPoints: program.data.minRedeemPoints,
          }
        : null,
    program: program.data,
  };
}

/** The client's membership, points and package sessions, with "Use" per session. */
export function ClientBenefitsPanel({
  benefits,
  cart,
  onUse,
}: {
  benefits: ClientBenefits;
  cart: Cart;
  onUse: (pkg: CustomerPackage, item: CustomerPackageItem) => void;
}) {
  const ctx = useFormatContext();
  const { packages, membership, points } = benefits;
  const sessionsLeft = (packages ?? []).flatMap((pkg) =>
    pkg.items
      .map((item) => ({ pkg, item, left: item.remaining - sessionsInCart(cart, item.id) }))
      .filter((s) => s.item.remaining > 0),
  );
  if (!membership && !points && sessionsLeft.length === 0 && !benefits.packagesError) return null;

  return (
    <div
      className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm"
      aria-label="Client benefits"
    >
      {membership && (
        <p className="flex items-center gap-2">
          <Crown className="size-4 text-primary" aria-hidden />
          <span>
            <span className="font-medium">{membership.planName}</span> member ·{' '}
            {percent(membership.discountRate)} off services
          </span>
        </p>
      )}
      {points && (
        <p className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden />
          <span>
            <span className="font-medium tabular-nums">{points.balance}</span> points · worth{' '}
            {formatMoney(pointsValue(Math.max(points.balance, 0), points.pointValue), ctx)}
          </span>
        </p>
      )}
      {benefits.packagesError ? (
        <p className="text-destructive">Couldn&apos;t load the client&apos;s packages.</p>
      ) : (
        sessionsLeft.length > 0 && (
          <ul className="space-y-1" aria-label="Package sessions">
            {sessionsLeft.map(({ pkg, item, left }) => (
              <li key={item.id} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <Gift className="size-4 shrink-0 text-primary" aria-hidden />
                  <span className="truncate">
                    {item.serviceName}{' '}
                    <span className="text-muted-foreground">
                      · {pkg.name} · {sessions(Math.max(left, 0))} left
                    </span>
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={left <= 0}
                  onClick={() => onUse(pkg, item)}
                >
                  Use
                </Button>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}

/** The "Packages" tab of the till: packages and membership plans for sale. */
export function BenefitsForSale({
  clientChosen,
  onAdd,
}: {
  clientChosen: boolean;
  onAdd: (line: Omit<CartLine, 'key'>) => void;
}) {
  const ctx = useFormatContext();
  const packages = usePackages({ active: true });
  const plans = useMembershipPlans({ active: true });
  const error = packages.error ?? plans.error;

  if (error) {
    return (
      <QueryError
        error={error}
        onRetry={() => {
          void packages.refetch();
          void plans.refetch();
        }}
      />
    );
  }
  if (!packages.data || !plans.data) return <Skeleton className="h-40 w-full" />;
  if (packages.data.length === 0 && plans.data.length === 0) {
    return (
      <EmptyState
        icon={Gift}
        title="Nothing to sell here yet"
        description="Packages and membership plans are set up under Packages & loyalty."
      />
    );
  }

  const tile =
    'flex min-h-20 w-full flex-col justify-between gap-1 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50';
  return (
    <div className="space-y-3">
      {!clientChosen && (
        <p className="text-sm text-muted-foreground">
          Packages and memberships belong to a client: choose the client first.
        </p>
      )}
      <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        {packages.data.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className={tile}
              disabled={!clientChosen}
              onClick={() =>
                onAdd({
                  type: 'PACKAGE',
                  description: p.name,
                  unitPrice: p.price,
                  quantity: 1,
                  packageId: p.id,
                  employeeId: null,
                  discount: null,
                })
              }
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <Gift className="size-4 shrink-0" aria-hidden />
                {p.name}
              </span>
              <span className="text-xs text-muted-foreground">
                {p.services.map((s) => `${s.quantity} × ${s.serviceName}`).join(', ')}
              </span>
              <span className="text-sm text-muted-foreground tabular-nums">
                {formatMoney(p.price, ctx)}
              </span>
            </button>
          </li>
        ))}
        {plans.data.map((plan) => (
          <li key={plan.id}>
            <button
              type="button"
              className={tile}
              disabled={!clientChosen}
              onClick={() =>
                onAdd({
                  type: 'MEMBERSHIP',
                  description: `${plan.name} membership`,
                  unitPrice: plan.price,
                  quantity: 1,
                  membershipPlanId: plan.id,
                  employeeId: null,
                  discount: null,
                })
              }
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <Crown className="size-4 shrink-0" aria-hidden />
                {plan.name}
              </span>
              <span className="text-xs text-muted-foreground">
                {percent(plan.discountRate)} off services · {plan.durationMonths} month
                {plan.durationMonths === 1 ? '' : 's'}
              </span>
              <span className="text-sm text-muted-foreground tabular-nums">
                {formatMoney(plan.price, ctx)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
