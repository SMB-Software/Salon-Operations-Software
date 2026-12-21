'use client';

import type { Supplier } from '@salon/shared';
import { Loader2, Pencil, Plus, Truck } from 'lucide-react';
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
import { Label } from '@/components/ui/label';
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
import { errorMessage } from '@/lib/form-errors';
import { usePermission } from '@/stores/session-store';
import {
  type SupplierInput,
  useCreateSupplier,
  useSuppliers,
  useUpdateSupplier,
} from '../api/use-inventory';
import { Pager } from './inventory-bits';
import { InventoryNav } from './inventory-nav';

/** Who the business buys stock from. Retired, never deleted (orders keep them). */
export function SuppliersPanel() {
  const canManage = usePermission('suppliers.manage');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const deferred = useDeferredValue(search.trim());
  const suppliers = useSuppliers({ page, pageSize: 25, search: deferred || undefined });

  const newButton = canManage && (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden />
      New supplier
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Suppliers you order stock from."
        actions={newButton}
      />
      <InventoryNav />
      <Input
        type="search"
        placeholder="Search suppliers"
        aria-label="Search suppliers"
        className="sm:max-w-xs"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
      />

      {suppliers.isError ? (
        <QueryError error={suppliers.error} onRetry={() => void suppliers.refetch()} />
      ) : !suppliers.data ? (
        <Skeleton className="h-64 w-full" />
      ) : suppliers.data.items.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={deferred ? 'No matching suppliers' : 'No suppliers yet'}
          description="Add the companies you buy products from."
          action={!deferred ? newButton : undefined}
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Supplier</TableHead>
                  <TableHead className="hidden sm:table-cell">Phone</TableHead>
                  <TableHead className="hidden md:table-cell">Email</TableHead>
                  {canManage && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {suppliers.data.items.map((s) => (
                  <TableRow key={s.id} className={s.isActive ? undefined : 'opacity-60'}>
                    <TableCell>
                      <span className="font-medium">{s.name}</span>
                      {!s.isActive && (
                        <Badge variant="muted" className="ml-2">
                          Retired
                        </Badge>
                      )}
                      {s.contactName && (
                        <span className="block text-xs text-muted-foreground">{s.contactName}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">
                      {s.phone ?? '—'}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {s.email ?? '—'}
                    </TableCell>
                    {canManage && (
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${s.name}`}
                          onClick={() => setEditing(s)}
                        >
                          <Pencil />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pager meta={suppliers.data.meta} page={page} onPage={setPage} />
        </>
      )}

      {editing && (
        <SupplierDialog
          supplier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function SupplierDialog({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
  const create = useCreateSupplier();
  const update = useUpdateSupplier();
  const pending = create.isPending || update.isPending;
  const [form, setForm] = useState({
    name: supplier?.name ?? '',
    contactName: supplier?.contactName ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    address: supplier?.address ?? '',
    taxNumber: supplier?.taxNumber ?? '',
    notes: supplier?.notes ?? '',
  });
  const [isActive, setActive] = useState(supplier?.isActive ?? true);
  const [failure, setFailure] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });
  const valid = form.name.trim().length > 0;

  const submit = () => {
    const blank = (v: string) => v.trim() || null;
    const input: SupplierInput = {
      name: form.name.trim(),
      contactName: blank(form.contactName),
      phone: blank(form.phone),
      email: blank(form.email),
      address: blank(form.address),
      taxNumber: blank(form.taxNumber),
      notes: blank(form.notes),
      isActive,
    };
    const options = {
      onSuccess: () => {
        toast.success(supplier ? 'Supplier updated' : 'Supplier added');
        onClose();
      },
      onError: (error: unknown) => setFailure(errorMessage(error)),
    };
    if (supplier) update.mutate({ id: supplier.id, ...input }, options);
    else create.mutate(input, options);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{supplier ? 'Edit supplier' : 'New supplier'}</DialogTitle>
          <DialogDescription>
            Orders already placed keep the supplier they were sent to.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <FormField id="supplier-name" label="Name">
            <Input autoFocus maxLength={150} value={form.name} onChange={set('name')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="supplier-contact" label="Contact person (optional)">
              <Input maxLength={150} value={form.contactName} onChange={set('contactName')} />
            </FormField>
            <FormField id="supplier-phone" label="Phone (optional)">
              <Input type="tel" maxLength={20} value={form.phone} onChange={set('phone')} />
            </FormField>
            <FormField id="supplier-email" label="Email (optional)">
              <Input type="email" maxLength={254} value={form.email} onChange={set('email')} />
            </FormField>
            <FormField id="supplier-tax" label="Tax number (optional)">
              <Input maxLength={50} value={form.taxNumber} onChange={set('taxNumber')} />
            </FormField>
          </div>
          <FormField id="supplier-address" label="Address (optional)">
            <Textarea rows={2} maxLength={500} value={form.address} onChange={set('address')} />
          </FormField>
          <FormField id="supplier-notes" label="Notes (optional)">
            <Textarea rows={2} maxLength={1000} value={form.notes} onChange={set('notes')} />
          </FormField>
          {supplier && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="supplier-active"
                checked={isActive}
                onCheckedChange={(c) => setActive(c === true)}
              />
              <Label htmlFor="supplier-active">
                Active (retired suppliers cannot be ordered from)
              </Label>
            </div>
          )}
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {supplier ? 'Save supplier' : 'Add supplier'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
