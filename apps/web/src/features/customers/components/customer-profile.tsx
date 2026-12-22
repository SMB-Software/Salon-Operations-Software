'use client';

import type { Customer, CustomerNote } from '@salon/shared';
import {
  ArrowLeft,
  CalendarDays,
  Loader2,
  MoreHorizontal,
  NotebookPen,
  Pin,
  PinOff,
  Search,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { AppointmentStatusBadge } from '@/features/appointments/components/appointment-status';
import { CustomerBenefits } from '@/features/packages/components/customer-benefits';
import { CustomerInvoices } from '@/features/sales/components/customer-invoices';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  useAddNote,
  useCustomer,
  useCustomerAppointments,
  useCustomerNotes,
  useCustomers,
  useDeleteCustomer,
  useDeleteNote,
  useMergeCustomer,
  useUpdateNote,
  useVisitStats,
} from '../api/use-customers';
import { CustomerDialog, usePhoneFormatter } from './customer-form';

export function CustomerProfile({ id }: { id: string }) {
  const customer = useCustomer(id);
  const canManage = usePermission('customers.manage');
  const canMerge = usePermission('customers.merge');
  const canSeeSales = usePermission('sales.view');
  const canSeePackages = usePermission('packages.view');
  const canSeeMemberships = usePermission('memberships.view');
  const canSeePoints = usePermission('loyalty.view');
  const canSeeBenefits = canSeePackages || canSeeMemberships || canSeePoints;
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const remove = useDeleteCustomer();
  const router = useRouter();
  const phone = usePhoneFormatter();

  if (customer.isError) {
    return <QueryError error={customer.error} onRetry={() => void customer.refetch()} />;
  }
  if (!customer.data) return <Skeleton className="h-96 w-full" />;
  const c = customer.data;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/customers">
            <ArrowLeft aria-hidden />
            Clients
          </Link>
        </Button>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              {c.fullName}
            </h1>
            <p className="text-sm text-muted-foreground">
              {[phone(c.phone), c.email, c.city].filter(Boolean).join(' · ') ||
                'No contact details'}
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/appointments">
                <CalendarDays aria-hidden />
                Calendar
              </Link>
            </Button>
            {canManage && <Button onClick={() => setEditing(true)}>Edit</Button>}
            {(canManage || canMerge) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="More actions">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canMerge && (
                    <DropdownMenuItem onSelect={() => setMerging(true)}>
                      Merge a duplicate into this client
                    </DropdownMenuItem>
                  )}
                  {canManage && (
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
                      Delete client
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        {c.allergies && (
          <div
            role="note"
            className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/15 px-4 py-3 text-sm"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <span>
              <span className="font-medium">Allergies: </span>
              {c.allergies}
            </span>
          </div>
        )}
      </div>

      <VisitStats id={id} />

      <Tabs defaultValue="history">
        <TabsList>
          <TabsTrigger value="history">Appointments</TabsTrigger>
          {canSeeSales && <TabsTrigger value="invoices">Invoices</TabsTrigger>}
          {canSeeBenefits && <TabsTrigger value="benefits">Packages &amp; points</TabsTrigger>}
          <TabsTrigger value="notes">Notes</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>
        <TabsContent value="history">
          <AppointmentHistory id={id} />
        </TabsContent>
        {canSeeSales && (
          <TabsContent value="invoices">
            <CustomerInvoices customerId={id} />
          </TabsContent>
        )}
        {canSeeBenefits && (
          <TabsContent value="benefits">
            <CustomerBenefits customerId={id} />
          </TabsContent>
        )}
        <TabsContent value="notes">
          <Notes customerId={id} canWrite={canManage} />
        </TabsContent>
        <TabsContent value="details">
          <Details customer={c} />
        </TabsContent>
      </Tabs>

      <CustomerDialog open={editing} customer={c} onClose={() => setEditing(false)} />
      {merging && <MergeDialog target={c} onClose={() => setMerging(false)} />}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${c.fullName}?`}
        description="The client disappears from lists and search. Past appointments keep their name."
        confirmLabel="Delete client"
        destructive
        onConfirm={() =>
          remove.mutate(c.id, {
            onSuccess: () => {
              toast.success(`${c.fullName} deleted`);
              router.push('/customers');
            },
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      />
    </div>
  );
}

function VisitStats({ id }: { id: string }) {
  const stats = useVisitStats(id);
  const ctx = useFormatContext();
  const date = (iso: string | null) => (iso ? formatDateTime(iso, ctx) : '—');
  if (stats.isError) return <QueryError error={stats.error} onRetry={() => void stats.refetch()} />;
  const s = stats.data;
  const tiles: [string, string][] = [
    ['Visits', s ? String(s.visits) : '—'],
    ['No-shows / cancellations', s ? `${s.noShows} / ${s.cancellations}` : '—'],
    ['Last visit', s ? date(s.lastVisitAt) : '—'],
    ['Next appointment', s ? date(s.nextAppointmentAt) : '—'],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(([label, value]) => (
        <div key={label} className="rounded-xl border bg-card px-4 py-3">
          <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className="mt-1 font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AppointmentHistory({ id }: { id: string }) {
  const canView = usePermission('appointments.view');
  const appointments = useCustomerAppointments(id, canView);
  const ctx = useFormatContext();

  if (!canView) {
    return (
      <EmptyState
        icon={CalendarDays}
        title="Not available to you"
        description="Your role doesn't include the full appointment list."
      />
    );
  }
  if (appointments.isError) {
    return <QueryError error={appointments.error} onRetry={() => void appointments.refetch()} />;
  }
  if (!appointments.data) return <Skeleton className="h-40 w-full" />;
  if (appointments.data.items.length === 0) {
    return <EmptyState icon={CalendarDays} title="No appointments yet" />;
  }
  return (
    <Card className="divide-y py-0">
      {appointments.data.items.map((a) => (
        <div key={a.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="font-medium">{formatDateTime(a.startsAt, ctx)}</p>
            <p className="truncate text-sm text-muted-foreground">
              {a.lines.map((l) => `${l.serviceName} with ${l.employeeName}`).join(', ')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm tabular-nums">{formatMoney(a.total, ctx)}</span>
            <AppointmentStatusBadge status={a.status} />
          </div>
        </div>
      ))}
    </Card>
  );
}

function Notes({ customerId, canWrite }: { customerId: string; canWrite: boolean }) {
  const notes = useCustomerNotes(customerId);
  const add = useAddNote();
  const [body, setBody] = useState('');
  const ctx = useFormatContext();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    add.mutate(
      { customerId, body: body.trim() },
      {
        onSuccess: () => setBody(''),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  return (
    <div className="space-y-4">
      {canWrite && (
        <form onSubmit={submit} className="space-y-2">
          <Textarea
            aria-label="New note"
            placeholder="Formula used, preferences, anything the next stylist should know"
            rows={3}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="flex justify-end">
            <Button type="submit" disabled={add.isPending || !body.trim()}>
              {add.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Add note
            </Button>
          </div>
        </form>
      )}
      {notes.isError ? (
        <QueryError error={notes.error} onRetry={() => void notes.refetch()} />
      ) : !notes.data ? (
        <Skeleton className="h-24 w-full" />
      ) : notes.data.length === 0 ? (
        <EmptyState icon={NotebookPen} title="No notes yet" />
      ) : (
        <ul className="space-y-3">
          {notes.data.map((note) => (
            <NoteItem
              key={note.id}
              note={note}
              customerId={customerId}
              canWrite={canWrite}
              when={formatDateTime(note.createdAt, ctx)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function NoteItem({
  note,
  customerId,
  canWrite,
  when,
}: {
  note: CustomerNote;
  customerId: string;
  canWrite: boolean;
  when: string;
}) {
  const update = useUpdateNote();
  const remove = useDeleteNote();
  const onError = (error: Error) => toast.error(errorMessage(error));
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 text-sm whitespace-pre-wrap">{note.body}</p>
        {note.pinned && <Badge variant="secondary">Pinned</Badge>}
        {canWrite && (
          <div className="-mt-1 -mr-2 flex">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
              onClick={() =>
                update.mutate({ customerId, noteId: note.id, pinned: !note.pinned }, { onError })
              }
            >
              {note.pinned ? <PinOff /> : <Pin />}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Delete note"
              onClick={() => remove.mutate({ customerId, noteId: note.id }, { onError })}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {note.author.name ?? 'Someone'} · {when}
      </p>
    </li>
  );
}

function Details({ customer }: { customer: Customer }) {
  const ctx = useFormatContext();
  const consent = customer.consent;
  const agreed = (c: { sms: boolean; whatsapp: boolean; email: boolean }) =>
    [c.sms && 'SMS', c.whatsapp && 'WhatsApp', c.email && 'Email'].filter(Boolean);
  const channels = agreed(consent);
  const reminderChannels = agreed(customer.reminders);
  const rows: [string, string][] = [
    ['Gender', customer.gender ? customer.gender[0] + customer.gender.slice(1).toLowerCase() : '—'],
    ['Date of birth', customer.dateOfBirth ?? '—'],
    ['Address', [customer.addressLine1, customer.city].filter(Boolean).join(', ') || '—'],
    ['Client since', formatDateTime(customer.createdAt, ctx, { dateStyle: 'medium' })],
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Messages</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            <span className="text-muted-foreground">Appointment messages: </span>
            {reminderChannels.length ? reminderChannels.join(', ') : 'not agreed'}
          </p>
          <p>
            <span className="text-muted-foreground">Marketing: </span>
            {channels.length ? channels.join(', ') : 'not agreed'}
          </p>
          <p className="text-muted-foreground">
            {consent.updatedAt
              ? `Last changed ${formatDateTime(consent.updatedAt, ctx)}`
              : 'Never recorded.'}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

/** Pick the duplicate, then confirm: its notes and history move here and it disappears. */
function MergeDialog({ target, onClose }: { target: Customer; onClose: () => void }) {
  const [search, setSearch] = useState(target.fullName.split(' ')[0] ?? '');
  const deferred = useDeferredValue(search.trim());
  const results = useCustomers({ search: deferred || undefined, pageSize: 10 });
  const [source, setSource] = useState<Customer | null>(null);
  const merge = useMergeCustomer();
  const phone = usePhoneFormatter();
  const candidates = (results.data?.items ?? []).filter((c) => c.id !== target.id);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Merge a duplicate into {target.fullName}</DialogTitle>
          <DialogDescription>
            The duplicate’s appointments and notes move to {target.fullName}; empty details are
            filled from it. The duplicate is then removed. This can’t be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Find the duplicate"
            className="pl-9"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSource(null);
            }}
          />
        </div>
        <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label="Possible duplicates">
          {candidates.length === 0 && (
            <li className="py-6 text-center text-sm text-muted-foreground">
              No other clients found
            </li>
          )}
          {candidates.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                aria-pressed={source?.id === c.id}
                onClick={() => setSource(c)}
                className="w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-accent aria-pressed:border-primary aria-pressed:bg-accent"
              >
                <span className="font-medium">{c.fullName}</span>
                <span className="block text-muted-foreground">
                  {[phone(c.phone), c.email].filter(Boolean).join(' · ') || 'No contact details'}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!source || merge.isPending}
            onClick={() =>
              source &&
              merge.mutate(
                { targetId: target.id, sourceId: source.id },
                {
                  onSuccess: () => {
                    toast.success(`${source.fullName} merged into ${target.fullName}`);
                    onClose();
                  },
                  onError: (error) => toast.error(errorMessage(error)),
                },
              )
            }
          >
            {merge.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Merge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
