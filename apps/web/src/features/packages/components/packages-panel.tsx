'use client';

import { isMoney, type ServicePackage } from '@salon/shared';
import { Gift, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
import { useServices } from '@/features/services/api/use-services';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  type PackageInput,
  useCreatePackage,
  usePackages,
  useUpdatePackage,
} from '../api/use-packages';
import { sessions } from './benefit-badges';
import { BenefitsNav } from './benefits-nav';

/**
 * The package catalogue: bundles of service sessions sold at the till.
 * A package sold keeps the name, price, sessions and validity it was sold
 * with; changing or retiring one here only affects future sales.
 */
export function PackagesPanel() {
  const ctx = useFormatContext();
  const canManage = usePermission('packages.manage');
  const packages = usePackages();
  const update = useUpdatePackage();
  const [editing, setEditing] = useState<ServicePackage | 'new' | null>(null);

  const newButton = canManage && (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden />
      New package
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Packages & loyalty"
        description="Prepaid service packages, memberships and loyalty points."
        actions={newButton}
      />
      <BenefitsNav />
      <p className="text-sm text-muted-foreground">
        Sell packages at the point of sale and use their sessions at checkout. Changes here apply to
        packages sold from now on.
      </p>

      {packages.isError ? (
        <QueryError error={packages.error} onRetry={() => void packages.refetch()} />
      ) : !packages.data ? (
        <Skeleton className="h-64 w-full" />
      ) : packages.data.length === 0 ? (
        <EmptyState
          icon={Gift}
          title="No packages yet"
          description="Bundle sessions of one or more services at a price, e.g. five haircuts for the price of four."
          action={newButton}
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Package</TableHead>
                <TableHead className="hidden md:table-cell">Sessions</TableHead>
                <TableHead className="hidden sm:table-cell">Valid for</TableHead>
                <TableHead className="text-right">Price</TableHead>
                {canManage && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {packages.data.map((p) => {
                const contents = p.services
                  .map((s) => `${s.quantity} × ${s.serviceName}`)
                  .join(', ');
                return (
                  <TableRow key={p.id} className={p.isActive ? undefined : 'opacity-60'}>
                    <TableCell>
                      <span className="font-medium">{p.name}</span>
                      {!p.isActive && (
                        <Badge variant="muted" className="ml-2">
                          Not for sale
                        </Badge>
                      )}
                      <span className="block text-xs text-muted-foreground md:hidden">
                        {contents}
                      </span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{contents}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {p.validityDays ? `${p.validityDays} days` : 'No expiry'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(p.price, ctx)}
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
                                { id: p.id, isActive: !p.isActive },
                                { onError: (error) => toast.error(errorMessage(error)) },
                              )
                            }
                          >
                            {p.isActive ? 'Stop selling' : 'Sell again'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Edit ${p.name}`}
                            onClick={() => setEditing(p)}
                          >
                            <Pencil />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {editing && (
        <PackageDialog pkg={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

interface Row {
  serviceId: string;
  quantity: string;
}

function PackageDialog({ pkg, onClose }: { pkg: ServicePackage | null; onClose: () => void }) {
  const services = useServices({ status: 'active' });
  const create = useCreatePackage();
  const update = useUpdatePackage();
  const pending = create.isPending || update.isPending;

  const [name, setName] = useState(pkg?.name ?? '');
  const [description, setDescription] = useState(pkg?.description ?? '');
  const [price, setPrice] = useState(pkg?.price ?? '');
  const [validity, setValidity] = useState(pkg?.validityDays ? String(pkg.validityDays) : '');
  const [rows, setRows] = useState<Row[]>(
    pkg?.services.map((s) => ({ serviceId: s.serviceId, quantity: String(s.quantity) })) ?? [
      { serviceId: '', quantity: '5' },
    ],
  );
  const [failure, setFailure] = useState<string | null>(null);

  const whole = (v: string, max: number) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= max;
  const ids = rows.map((r) => r.serviceId);
  const duplicate = ids.some((id, i) => id && ids.indexOf(id) !== i);
  const valid =
    name.trim().length > 0 &&
    isMoney(price) &&
    (validity === '' || whole(validity, 3650)) &&
    rows.length > 0 &&
    rows.every((r) => r.serviceId && whole(r.quantity, 999)) &&
    !duplicate;

  const submit = () => {
    const input: PackageInput = {
      name: name.trim(),
      description: description.trim() || null,
      price,
      validityDays: validity ? Number(validity) : null,
      services: rows.map((r) => ({ serviceId: r.serviceId, quantity: Number(r.quantity) })),
    };
    const options = {
      onSuccess: () => {
        toast.success(pkg ? 'Package updated' : 'Package added');
        onClose();
      },
      onError: (error: unknown) => setFailure(errorMessage(error)),
    };
    if (pkg) update.mutate({ id: pkg.id, ...input }, options);
    else create.mutate(input, options);
  };

  const setRow = (index: number, patch: Partial<Row>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{pkg ? 'Edit package' : 'New package'}</DialogTitle>
          <DialogDescription>
            Packages already sold keep what they were sold with.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <FormField id="package-name" label="Name">
            <Input
              autoFocus
              maxLength={150}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField id="package-description" label="Description (optional)">
            <Textarea
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="package-price" label="Price">
              <Input
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value.trim())}
              />
            </FormField>
            <FormField
              id="package-validity"
              label="Valid for (days)"
              hint="Counted from the day it is sold. Empty: no expiry."
            >
              <Input
                inputMode="numeric"
                value={validity}
                onChange={(e) => setValidity(e.target.value.trim())}
              />
            </FormField>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Sessions</legend>
            {rows.map((row, i) => (
              <div key={i} className="grid grid-cols-[1fr_5rem_auto] items-end gap-2">
                <FormField id={`package-service-${i}`} label="Service">
                  <NativeSelect
                    value={row.serviceId}
                    onChange={(e) => setRow(i, { serviceId: e.target.value })}
                  >
                    <option value="">Choose a service</option>
                    {services.data?.items.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField id={`package-quantity-${i}`} label="Sessions">
                  <Input
                    inputMode="numeric"
                    value={row.quantity}
                    onChange={(e) => setRow(i, { quantity: e.target.value.trim() })}
                  />
                </FormField>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Remove service"
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            {duplicate && (
              <p className="text-sm text-destructive">Each service appears once per package.</p>
            )}
            {rows.length < 20 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRows([...rows, { serviceId: '', quantity: '1' }])}
              >
                <Plus aria-hidden />
                Add a service
              </Button>
            )}
            {rows.every((r) => whole(r.quantity, 999)) && (
              <p className="text-xs text-muted-foreground">
                {sessions(rows.reduce((sum, r) => sum + Number(r.quantity), 0))} in all.
              </p>
            )}
          </fieldset>

          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {pkg ? 'Save package' : 'Add package'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
