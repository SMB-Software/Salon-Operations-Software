'use client';

import { type CustomerMembership, localDate } from '@salon/shared';
import { Crown, Gift, Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdjustPoints, useLoyaltyAccount } from '@/features/loyalty/api/use-loyalty';
import { useCustomerMemberships } from '@/features/memberships/api/use-memberships';
import { CancelMembershipDialog } from '@/features/memberships/components/memberships-panel';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import { useCustomerPackages } from '../api/use-packages';
import {
  MembershipStatusBadge,
  PackageStatusBadge,
  percent,
  POINTS_TYPE_LABEL,
} from './benefit-badges';
import { ClientPackageDialog, sessionsLeft } from './client-packages-panel';

/** A client's packages, memberships and points (client profile). */
export function CustomerBenefits({ customerId }: { customerId: string }) {
  const canPackages = usePermission('packages.view');
  const canMemberships = usePermission('memberships.view');
  const canLoyalty = usePermission('loyalty.view');
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {canLoyalty && <Points customerId={customerId} />}
      {canMemberships && <Memberships customerId={customerId} />}
      {canPackages && <Packages customerId={customerId} />}
    </div>
  );
}

function Packages({ customerId }: { customerId: string }) {
  const held = useCustomerPackages({ customerId, pageSize: 50 });
  const [open, setOpen] = useState<string | null>(null);
  const shown = held.data?.items.filter((p) => p.status !== 'VOID') ?? [];
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Gift className="size-4" aria-hidden />
          Packages
        </CardTitle>
      </CardHeader>
      <CardContent>
        {held.isError ? (
          <QueryError error={held.error} onRetry={() => void held.refetch()} />
        ) : !held.data ? (
          <Skeleton className="h-20 w-full" />
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No packages. Sell one at the point of sale.
          </p>
        ) : (
          <ul className="divide-y">
            {shown.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setOpen(p.id)}
                  className="flex w-full flex-col gap-1 py-2 text-left hover:bg-accent/40 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span>
                    <span className="font-medium">{p.name}</span>
                    <span className="block text-sm text-muted-foreground">{sessionsLeft(p)}</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    {p.expiresOn ? `Expires ${p.expiresOn}` : 'No expiry'}
                    <PackageStatusBadge held={p} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {open && <ClientPackageDialog id={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function Memberships({ customerId }: { customerId: string }) {
  const ctx = useFormatContext();
  const today = localDate(new Date(), ctx.timeZone);
  const canManage = usePermission('memberships.manage');
  const memberships = useCustomerMemberships({ customerId, pageSize: 20 });
  const [cancelling, setCancelling] = useState<CustomerMembership | null>(null);
  const shown = memberships.data?.items.filter((m) => m.status !== 'VOID') ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Crown className="size-4" aria-hidden />
          Membership
        </CardTitle>
      </CardHeader>
      <CardContent>
        {memberships.isError ? (
          <QueryError error={memberships.error} onRetry={() => void memberships.refetch()} />
        ) : !memberships.data ? (
          <Skeleton className="h-20 w-full" />
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Not a member.</p>
        ) : (
          <ul className="divide-y">
            {shown.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{m.planName}</span>{' '}
                  <span className="text-sm text-muted-foreground">
                    · {percent(m.discountRate)} off services
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {m.startsOn} – {m.endsOn}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <MembershipStatusBadge membership={m} today={today} />
                  {canManage && m.status === 'ACTIVE' && (
                    <Button variant="ghost" size="sm" onClick={() => setCancelling(m)}>
                      Cancel
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {cancelling && (
        <CancelMembershipDialog membership={cancelling} onClose={() => setCancelling(null)} />
      )}
    </Card>
  );
}

function Points({ customerId }: { customerId: string }) {
  const ctx = useFormatContext();
  const canManage = usePermission('loyalty.manage');
  const account = useLoyaltyAccount(customerId);
  const [adjusting, setAdjusting] = useState(false);
  const a = account.data;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="size-4" aria-hidden />
          Loyalty points
        </CardTitle>
        {canManage && a && (
          <Button variant="outline" size="sm" onClick={() => setAdjusting(true)}>
            Adjust
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {account.isError ? (
          <QueryError error={account.error} onRetry={() => void account.refetch()} />
        ) : !a ? (
          <Skeleton className="h-20 w-full" />
        ) : (
          <>
            <p>
              <span className="text-2xl font-semibold tabular-nums">{a.balance}</span>{' '}
              <span className="text-sm text-muted-foreground">
                points · worth {formatMoney(a.balanceValue, ctx)}
              </span>
            </p>
            {a.transactions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No points yet.</p>
            ) : (
              <ul
                className="max-h-56 space-y-1 overflow-y-auto text-sm"
                aria-label="Points history"
              >
                {a.transactions.map((t) => (
                  <li key={t.id} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {POINTS_TYPE_LABEL[t.type]}
                      {t.invoice && ` · ${t.invoice.number}`}
                      {t.reason && ` · ${t.reason}`}
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(t.createdAt, ctx, { dateStyle: 'medium' })}
                      </span>
                    </span>
                    <span
                      className={
                        t.points < 0
                          ? 'shrink-0 text-destructive tabular-nums'
                          : 'shrink-0 text-success tabular-nums'
                      }
                    >
                      {t.points > 0 ? `+${t.points}` : t.points}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
      {adjusting && a && (
        <AdjustPointsDialog
          customerId={customerId}
          balance={a.balance}
          onClose={() => setAdjusting(false)}
        />
      )}
    </Card>
  );
}

function AdjustPointsDialog({
  customerId,
  balance,
  onClose,
}: {
  customerId: string;
  balance: number;
  onClose: () => void;
}) {
  const adjust = useAdjustPoints();
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const n = /^-?\d+$/.test(points) ? Number(points) : null;
  const valid = n !== null && n !== 0 && Math.abs(n) <= 1_000_000 && reason.trim().length > 0;
  const below = n !== null && balance + n < 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !adjust.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust points</DialogTitle>
          <DialogDescription>
            Balance now: {balance} points. Use a minus sign to take points away.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || below) return;
            adjust.mutate(
              { customerId, points: n!, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success('Points adjusted');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="points-amount" label="Points" hint="e.g. 50 or -20">
            <Input
              autoFocus
              inputMode="numeric"
              value={points}
              onChange={(e) => setPoints(e.target.value.trim())}
            />
          </FormField>
          <FormField id="points-reason" label="Reason" hint="Kept in the client's points history.">
            <Input maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {below && <FormAlert>The balance cannot go below zero.</FormAlert>}
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || below || adjust.isPending}>
              {adjust.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
