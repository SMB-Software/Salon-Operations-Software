'use client';

import {
  type CustomerMembership,
  isMoney,
  isRate,
  localDate,
  type MembershipPlan,
} from '@salon/shared';
import { ChevronLeft, ChevronRight, Crown, Loader2, Pencil, Plus, Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { MembershipStatusBadge, percent } from '@/features/packages/components/benefit-badges';
import { BenefitsNav } from '@/features/packages/components/benefits-nav';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  type PlanInput,
  useCancelMembership,
  useCreatePlan,
  useCustomerMemberships,
  useMembershipPlans,
  useUpdatePlan,
} from '../api/use-memberships';

/**
 * Membership plans and the clients who hold them. While a membership is
 * current, the till takes its discount off the client's services.
 */
export function MembershipsPanel() {
  const canManage = usePermission('memberships.manage');
  const [editing, setEditing] = useState<MembershipPlan | 'new' | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Packages & loyalty"
        description="Prepaid service packages, memberships and loyalty points."
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden />
              New plan
            </Button>
          )
        }
      />
      <BenefitsNav />
      <Plans canManage={canManage} onEdit={setEditing} />
      <Members canManage={canManage} />
      {editing && (
        <PlanDialog plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function Plans({
  canManage,
  onEdit,
}: {
  canManage: boolean;
  onEdit: (plan: MembershipPlan | 'new') => void;
}) {
  const ctx = useFormatContext();
  const plans = useMembershipPlans();
  const update = useUpdatePlan();

  return (
    <section className="space-y-3" aria-labelledby="plans-title">
      <h2 id="plans-title" className="text-lg font-semibold">
        Plans
      </h2>
      {plans.isError ? (
        <QueryError error={plans.error} onRetry={() => void plans.refetch()} />
      ) : !plans.data ? (
        <Skeleton className="h-32 w-full" />
      ) : plans.data.length === 0 ? (
        <EmptyState
          icon={Crown}
          title="No membership plans yet"
          description="A plan gives members a discount on services for a number of months."
          action={
            canManage && (
              <Button onClick={() => onEdit('new')}>
                <Plus aria-hidden />
                New plan
              </Button>
            )
          }
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plan</TableHead>
                <TableHead>Discount</TableHead>
                <TableHead className="hidden sm:table-cell">Length</TableHead>
                <TableHead className="text-right">Price</TableHead>
                {canManage && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.data.map((plan) => (
                <TableRow key={plan.id} className={plan.isActive ? undefined : 'opacity-60'}>
                  <TableCell>
                    <span className="font-medium">{plan.name}</span>
                    {!plan.isActive && (
                      <Badge variant="muted" className="ml-2">
                        Not for sale
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {percent(plan.discountRate)} off services
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {plan.durationMonths} month{plan.durationMonths === 1 ? '' : 's'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(plan.price, ctx)}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={update.isPending}
                          onClick={() =>
                            update.mutate(
                              { id: plan.id, isActive: !plan.isActive },
                              { onError: (error) => toast.error(errorMessage(error)) },
                            )
                          }
                        >
                          {plan.isActive ? 'Stop selling' : 'Sell again'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${plan.name}`}
                          onClick={() => onEdit(plan)}
                        >
                          <Pencil />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </section>
  );
}

function Members({ canManage }: { canManage: boolean }) {
  const ctx = useFormatContext();
  const today = localDate(new Date(), ctx.timeZone);
  const [search, setSearch] = useState('');
  const [currentOnly, setCurrentOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<CustomerMembership | null>(null);
  const deferred = useDeferredValue(search.trim());
  const members = useCustomerMemberships({
    page,
    search: deferred || undefined,
    current: currentOnly || undefined,
  });
  const meta = members.data?.meta;

  return (
    <section className="space-y-3" aria-labelledby="members-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="members-title" className="text-lg font-semibold">
          Members
        </h2>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative">
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search members"
              placeholder="Client or plan"
              className="pl-9 sm:w-60"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={currentOnly}
              onCheckedChange={(checked) => {
                setCurrentOnly(checked === true);
                setPage(1);
              }}
            />
            Current only
          </label>
        </div>
      </div>

      {members.isError ? (
        <QueryError error={members.error} onRetry={() => void members.refetch()} />
      ) : !members.data ? (
        <Skeleton className="h-40 w-full" />
      ) : members.data.items.length === 0 ? (
        <EmptyState
          icon={Crown}
          title={deferred || currentOnly ? 'No matching members' : 'No memberships sold yet'}
          description="Memberships are sold at the point of sale."
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="hidden sm:table-cell">Period</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.data.items.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{m.customer.fullName}</TableCell>
                    <TableCell>
                      {m.planName}
                      <span className="block text-xs text-muted-foreground">
                        {percent(m.discountRate)} off
                      </span>
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">
                      {m.startsOn} – {m.endsOn}
                    </TableCell>
                    <TableCell>
                      <MembershipStatusBadge membership={m} today={today} />
                    </TableCell>
                    {canManage && (
                      <TableCell>
                        {m.status === 'ACTIVE' && (
                          <Button variant="outline" size="sm" onClick={() => setCancelling(m)}>
                            Cancel
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <span>
                Page {meta.page} of {meta.totalPages}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next page"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </>
      )}
      {cancelling && (
        <CancelMembershipDialog membership={cancelling} onClose={() => setCancelling(null)} />
      )}
    </section>
  );
}

export function CancelMembershipDialog({
  membership,
  onClose,
}: {
  membership: CustomerMembership;
  onClose: () => void;
}) {
  const cancel = useCancelMembership();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = reason.trim().length > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !cancel.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel {membership.planName}?</DialogTitle>
          <DialogDescription>
            {membership.customer.fullName} loses the member discount now. To pay money back, refund
            the sale instead.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            cancel.mutate(
              { id: membership.id, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success('Membership cancelled');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="membership-reason" label="Reason" hint="Kept in the audit log.">
            <Input
              autoFocus
              maxLength={255}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Keep it
            </Button>
            <Button type="submit" variant="destructive" disabled={!valid || cancel.isPending}>
              {cancel.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Cancel membership
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PlanDialog({ plan, onClose }: { plan: MembershipPlan | null; onClose: () => void }) {
  const create = useCreatePlan();
  const update = useUpdatePlan();
  const pending = create.isPending || update.isPending;
  const [name, setName] = useState(plan?.name ?? '');
  const [description, setDescription] = useState(plan?.description ?? '');
  const [price, setPrice] = useState(plan?.price ?? '');
  const [months, setMonths] = useState(plan ? String(plan.durationMonths) : '12');
  const [rate, setRate] = useState(plan ? String(Number(plan.discountRate)) : '');
  const [failure, setFailure] = useState<string | null>(null);

  const monthsValid = /^\d+$/.test(months) && Number(months) >= 1 && Number(months) <= 120;
  const valid = name.trim().length > 0 && isMoney(price) && monthsValid && isRate(rate);

  const submit = () => {
    const input: PlanInput = {
      name: name.trim(),
      description: description.trim() || null,
      price,
      durationMonths: Number(months),
      discountRate: rate,
    };
    const options = {
      onSuccess: () => {
        toast.success(plan ? 'Plan updated' : 'Plan added');
        onClose();
      },
      onError: (error: unknown) => setFailure(errorMessage(error)),
    };
    if (plan) update.mutate({ id: plan.id, ...input }, options);
    else create.mutate(input, options);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{plan ? 'Edit plan' : 'New membership plan'}</DialogTitle>
          <DialogDescription>
            Memberships already sold keep the price and discount they were sold with.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <FormField id="plan-name" label="Name">
            <Input
              autoFocus
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField id="plan-description" label="Description (optional)">
            <Textarea
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="plan-price" label="Price">
              <Input
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value.trim())}
              />
            </FormField>
            <FormField id="plan-months" label="Months">
              <Input
                inputMode="numeric"
                value={months}
                onChange={(e) => setMonths(e.target.value.trim())}
              />
            </FormField>
            <FormField id="plan-rate" label="Discount %" hint="Off services">
              <Input
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value.trim())}
              />
            </FormField>
          </div>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {plan ? 'Save plan' : 'Add plan'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
