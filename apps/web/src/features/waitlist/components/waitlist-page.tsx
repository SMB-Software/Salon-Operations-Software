'use client';

import {
  type Customer,
  localDate,
  minutesToTime,
  WAITLIST_STATUS_LABELS,
  type WaitlistEntry,
  type WaitlistStatus,
} from '@salon/shared';
import { ArrowLeft, ListPlus, Loader2, MapPin, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { useCustomers } from '@/features/customers/api/use-customers';
import { usePhoneFormatter } from '@/features/customers/components/customer-form';
import { TIME_OPTIONS } from '@/features/employees/lib/time-options';
import { useBookableServices } from '@/features/services/api/use-services';
import { errorMessage } from '@/lib/form-errors';
import { useWorkingBranch } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import { useAddToWaitlist, useRemoveFromWaitlist, useWaitlist } from '../api/use-waitlist';

const STATUS_TONE: Record<WaitlistStatus, 'info' | 'success' | 'muted' | 'warning'> = {
  WAITING: 'warning',
  OFFERED: 'info',
  BOOKED: 'success',
  EXPIRED: 'muted',
  CANCELLED: 'muted',
};

const timeWindow = (entry: Pick<WaitlistEntry, 'fromMinute' | 'toMinute'>) =>
  entry.fromMinute === null && entry.toMinute === null
    ? 'Any time'
    : `${entry.fromMinute === null ? 'Opening' : minutesToTime(entry.fromMinute)}–${
        entry.toMinute === null ? 'closing' : minutesToTime(entry.toMinute)
      }`;

/**
 * Appointments → Waitlist (Phase 9): clients who want a time on a full day.
 * When a time opens they are told by message and the desk sees it in the
 * inbox; booking them closes their entry.
 */
export function WaitlistPage() {
  const branch = useWorkingBranch();
  const canAdd = usePermission('appointments.create');
  const [date, setDate] = useState('');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<WaitlistEntry | null>(null);
  const list = useWaitlist({
    ...(branch ? { branchId: branch.id } : {}),
    ...(date ? { date } : {}),
  });
  const remove = useRemoveFromWaitlist();
  const phone = usePhoneFormatter();

  if (!branch) {
    return (
      <div className="space-y-6">
        <PageHeader title="Waitlist" />
        <EmptyState
          icon={MapPin}
          title="No branch to show"
          description="You don't have access to any branch yet."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Waitlist"
        description={`${branch.name}: clients waiting for a time to open up.`}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/appointments">
                <ArrowLeft aria-hidden />
                Calendar
              </Link>
            </Button>
            {canAdd && (
              <Button onClick={() => setAdding(true)}>
                <ListPlus aria-hidden />
                Add to waitlist
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-end gap-2">
        <FormField id="wl-date" label="Date" className="w-44">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
        {date && (
          <Button variant="ghost" size="sm" onClick={() => setDate('')}>
            <X aria-hidden />
            All dates
          </Button>
        )}
      </div>

      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Skeleton className="h-64 w-full" />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          icon={ListPlus}
          title="Nobody is waiting"
          description="Clients join from the booking page when a day is full, or the desk adds them here."
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Service</TableHead>
                <TableHead>Time</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="sr-only">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap tabular-nums">{entry.date}</TableCell>
                  <TableCell>
                    <span className="font-medium">{entry.customer.fullName}</span>
                    {entry.customer.phone && (
                      <span className="block text-xs text-muted-foreground">
                        {phone(entry.customer.phone)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {entry.service.name}
                    {entry.employee && (
                      <span className="block text-xs text-muted-foreground">
                        with {entry.employee.fullName}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{timeWindow(entry)}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_TONE[entry.status]}>
                      {WAITLIST_STATUS_LABELS[entry.status]}
                    </Badge>
                    {entry.source === 'ONLINE' && (
                      <span className="ml-2 text-xs text-muted-foreground">online</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {canAdd && (
                      <Button variant="ghost" size="sm" onClick={() => setRemoving(entry)}>
                        Remove
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {adding && (
        <AddDialog
          branchId={branch.id}
          today={localDate(new Date(), branch.timezone)}
          onClose={() => setAdding(false)}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove from the waitlist?"
        description={removing ? `${removing.customer.fullName} won't be told if a time opens.` : ''}
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (!removing) return;
          remove.mutate(removing.id, {
            onSuccess: () => toast.success('Removed from the waitlist'),
            onError: (error) => toast.error(errorMessage(error)),
          });
          setRemoving(null);
        }}
      />
    </div>
  );
}

function AddDialog({
  branchId,
  today,
  onClose,
}: {
  branchId: string;
  today: string;
  onClose: () => void;
}) {
  const add = useAddToWaitlist();
  const services = useBookableServices(branchId);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search.trim());
  const results = useCustomers({ search: q, pageSize: 6 }, { enabled: q.length >= 2 });
  const [form, setForm] = useState({ serviceId: '', date: today, from: '', to: '', notes: '' });
  const badWindow = form.from !== '' && form.to !== '' && Number(form.from) > Number(form.to);
  const ready = Boolean(customer && form.serviceId && form.date >= today && !badWindow);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || !customer) return;
    add.mutate(
      {
        branchId,
        customerId: customer.id,
        serviceId: form.serviceId,
        date: form.date,
        fromMinute: form.from === '' ? null : Number(form.from),
        toMinute: form.to === '' ? null : Number(form.to),
        notes: form.notes.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success(`${customer.fullName} is on the waitlist`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !add.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add to the waitlist</DialogTitle>
          <DialogDescription>
            They are told by message (if they agreed to appointment messages) when a time opens.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {customer ? (
            <div className="flex items-center justify-between rounded-lg border bg-accent/40 px-3 py-2">
              <span className="font-medium">{customer.fullName}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setCustomer(null)}>
                Change
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="wl-client">Client</Label>
              <div className="relative">
                <Search
                  className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  id="wl-client"
                  autoComplete="off"
                  placeholder="Name or mobile number"
                  className="pl-9"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {q.length >= 2 && (
                <ul className="space-y-1" aria-label="Matching clients">
                  {results.data?.items.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => setCustomer(c)}
                        className="w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
                      >
                        {c.fullName}
                        <span className="text-muted-foreground">
                          {' '}
                          · {c.phone ?? c.email ?? 'no contact'}
                        </span>
                      </button>
                    </li>
                  ))}
                  {results.data?.items.length === 0 && (
                    <li className="px-1 text-sm text-muted-foreground">No client found.</li>
                  )}
                </ul>
              )}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="wl-service" label="Service">
              <NativeSelect
                value={form.serviceId}
                onChange={(e) => setForm({ ...form, serviceId: e.target.value })}
              >
                <option value="">Choose…</option>
                {services.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="wl-day" label="Date">
              <Input
                type="date"
                min={today}
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </FormField>
            <FormField id="wl-from" label="From (optional)">
              <NativeSelect
                value={form.from}
                onChange={(e) => setForm({ ...form, from: e.target.value })}
              >
                <option value="">Opening</option>
                {TIME_OPTIONS.slice(0, -1).map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField
              id="wl-to"
              label="Until (optional)"
              error={badWindow ? 'Before the start' : undefined}
            >
              <NativeSelect
                value={form.to}
                onChange={(e) => setForm({ ...form, to: e.target.value })}
              >
                <option value="">Closing</option>
                {TIME_OPTIONS.slice(0, -1).map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <FormField id="wl-notes" label="Notes (optional)">
            <Textarea
              rows={2}
              maxLength={500}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </FormField>
          {add.isError && <FormAlert>{errorMessage(add.error)}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={add.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || add.isPending}>
              {add.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
