'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  RESOURCE_TYPES,
  type Resource,
  type ResourceType,
  type Service,
  type ServiceCategory,
} from '@salon/shared';
import {
  Armchair,
  FolderOpen,
  Loader2,
  MoreHorizontal,
  Plus,
  Scissors,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatusBadge } from '@/components/shared/status-badge';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { formatMoney } from '@/lib/format';
import { applyServerErrors, errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission, useSessionStore } from '@/stores/session-store';
import {
  useCreateCategory,
  useCreateResource,
  useCreateService,
  useDeleteCategory,
  useDeleteResource,
  useDeleteService,
  useResources,
  useServiceCategories,
  useServices,
  useUpdateCategory,
  useUpdateResource,
  useUpdateService,
} from '../api/use-services';
import { formatDuration } from '../lib/format-duration';

const RESOURCE_LABEL: Record<ResourceType, string> = {
  ROOM: 'Room',
  CHAIR: 'Chair',
  BED: 'Bed',
  STATION: 'Station',
  EQUIPMENT: 'Equipment',
  OTHER: 'Other',
};

/** Services: the catalogue, its categories and the rooms/chairs services need. */
export function ServicesPanel() {
  const canManage = usePermission('services.manage');
  return (
    <div className="space-y-6">
      <PageHeader title="Services" description="What you offer, for how long and at what price." />
      <Tabs defaultValue="services">
        <TabsList>
          <TabsTrigger value="services">Services</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="resources">Rooms &amp; equipment</TabsTrigger>
        </TabsList>
        <TabsContent value="services">
          <ServiceList canManage={canManage} />
        </TabsContent>
        <TabsContent value="categories">
          <CategoryList canManage={canManage} />
        </TabsContent>
        <TabsContent value="resources">
          <ResourceList canManage={canManage} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// --- Services --------------------------------------------------------------------

function ServiceList({ canManage }: { canManage: boolean }) {
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const services = useServices({
    search: search.trim() || undefined,
    categoryId: categoryId || undefined,
  });
  const categories = useServiceCategories();
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Service | null>(null);
  const remove = useDeleteService();
  const ctx = useFormatContext();
  const categoryName = (id: string | null) =>
    categories.data?.find((c) => c.id === id)?.name ?? 'Uncategorised';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-72">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search services"
            placeholder="Search services"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <NativeSelect
          aria-label="Category"
          className="sm:w-52"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">All categories</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        {canManage && (
          <Button className="sm:ml-auto" onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            Add service
          </Button>
        )}
      </div>

      {services.isError ? (
        <QueryError error={services.error} onRetry={() => void services.refetch()} />
      ) : !services.data ? (
        <Skeleton className="h-48 w-full" />
      ) : services.data.items.length === 0 ? (
        <EmptyState
          icon={Scissors}
          title={search || categoryId ? 'No matching services' : 'No services yet'}
          description={search || categoryId ? undefined : 'Add the services clients can book.'}
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Service</TableHead>
                <TableHead className="hidden sm:table-cell">Category</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="hidden md:table-cell">Status</TableHead>
                {canManage && (
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {services.data.items.map((service) => (
                <TableRow key={service.id}>
                  <TableCell className="font-medium">
                    {service.name}
                    {service.branchPrices.length > 0 && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        Branch prices set
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {categoryName(service.categoryId)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDuration(service.durationMinutes)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">
                    {formatMoney(service.price, ctx)}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <StatusBadge status={service.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${service.name}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setEditing(service)}>
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setDeleting(service)}
                          >
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          {editing && (
            <ServiceForm
              key={editing === 'new' ? 'new' : editing.id}
              editing={editing}
              categories={categories.data ?? []}
              onClose={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="It can no longer be booked. Existing appointments keep it."
        confirmLabel="Delete service"
        destructive
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => toast.success(`${deleting.name} deleted`),
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      />
    </div>
  );
}

const money = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount, e.g. 1500 or 1500.50');
const minutes = z.coerce
  .number<string | number>()
  .int('Whole minutes')
  .min(5, 'At least 5 minutes')
  .max(720, 'At most 12 hours')
  .refine((v) => v % 5 === 0, 'Use steps of 5 minutes');

const serviceSchema = z.object({
  name: z.string().trim().min(1, 'Enter the service name').max(150),
  description: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => v || null),
  categoryId: z.string().transform((v) => v || null),
  durationMinutes: minutes,
  price: money,
  isActive: z.boolean(),
  resourceIds: z.array(z.string()),
  branchPrices: z.array(
    z.object({
      branchId: z.string(),
      price: z
        .string()
        .trim()
        .refine((v) => !v || money.safeParse(v).success, 'Enter an amount'),
      durationMinutes: z
        .string()
        .trim()
        .refine((v) => !v || minutes.safeParse(v).success, '5–720 minutes, steps of 5'),
    }),
  ),
});

function ServiceForm({
  editing,
  categories,
  onClose,
}: {
  editing: Service | 'new';
  categories: ServiceCategory[];
  onClose: () => void;
}) {
  const isNew = editing === 'new';
  const branches = useSessionStore((s) => s.me?.branches ?? []);
  const resources = useResources();
  const create = useCreateService();
  const update = useUpdateService();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: isNew ? '' : editing.name,
      description: isNew ? '' : (editing.description ?? ''),
      categoryId: isNew ? '' : (editing.categoryId ?? ''),
      durationMinutes: isNew ? 30 : editing.durationMinutes,
      price: isNew ? '' : editing.price,
      isActive: isNew ? true : editing.isActive,
      resourceIds: isNew ? [] : editing.resourceIds,
      branchPrices: branches.map((b) => {
        const own = isNew ? undefined : editing.branchPrices.find((p) => p.branchId === b.id);
        return {
          branchId: b.id,
          price: own?.price ?? '',
          durationMinutes: own?.durationMinutes ? String(own.durationMinutes) : '',
        };
      }),
    },
  });
  const { fields } = useFieldArray({ control, name: 'branchPrices' });

  const pending = create.isPending || update.isPending;
  const onSubmit = handleSubmit((values) => {
    const input = {
      ...values,
      branchPrices: values.branchPrices
        .filter((p) => p.price)
        .map((p) => ({
          branchId: p.branchId,
          price: p.price,
          durationMinutes: p.durationMinutes ? Number(p.durationMinutes) : null,
        })),
    };
    const options = {
      onSuccess: () => {
        toast.success(isNew ? `${values.name} added` : 'Service saved');
        onClose();
      },
      onError: (error: Error) =>
        setFailure(applyServerErrors(error, setError, ['name', 'durationMinutes', 'price'])),
    };
    if (isNew) create.mutate(input, options);
    else update.mutate({ id: editing.id, ...input }, options);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{isNew ? 'Add a service' : `Edit ${editing.name}`}</DialogTitle>
        <DialogDescription>
          Price and duration apply at every branch unless a branch sets its own.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="service-name"
          label="Name"
          error={errors.name?.message}
          className="sm:col-span-2"
        >
          <Input {...register('name')} />
        </FormField>
        <FormField id="service-category" label="Category">
          <NativeSelect {...register('categoryId')}>
            <option value="">Uncategorised</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <div className="grid grid-cols-2 gap-4">
          <FormField id="service-duration" label="Minutes" error={errors.durationMinutes?.message}>
            <Input
              type="number"
              inputMode="numeric"
              step={5}
              min={5}
              {...register('durationMinutes')}
            />
          </FormField>
          <FormField id="service-price" label="Price" error={errors.price?.message}>
            <Input inputMode="decimal" {...register('price')} />
          </FormField>
        </div>
        <FormField id="service-description" label="Description" className="sm:col-span-2">
          <Textarea rows={2} {...register('description')} />
        </FormField>
      </div>

      {(resources.data?.length ?? 0) > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Needs one of these</legend>
          <p className="text-xs text-muted-foreground">
            Leave empty when the service needs no particular room or equipment.
          </p>
          <Controller
            control={control}
            name="resourceIds"
            render={({ field }) => (
              <div className="grid gap-2 sm:grid-cols-2">
                {resources.data!.map((r) => (
                  <div key={r.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`res-${r.id}`}
                      checked={field.value.includes(r.id)}
                      onCheckedChange={(checked) =>
                        field.onChange(
                          checked
                            ? [...field.value, r.id]
                            : field.value.filter((id) => id !== r.id),
                        )
                      }
                    />
                    <Label htmlFor={`res-${r.id}`} className="font-normal">
                      {r.name}
                      <span className="text-muted-foreground">
                        {' '}
                        · {branches.find((b) => b.id === r.branchId)?.name}
                      </span>
                    </Label>
                  </div>
                ))}
              </div>
            )}
          />
        </fieldset>
      )}

      {branches.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Branch prices (optional)</legend>
          <div className="space-y-2">
            {fields.map((field, i) => (
              <div key={field.id} className="grid grid-cols-[1fr_7rem_6rem] items-center gap-2">
                <span className="truncate text-sm">
                  {branches.find((b) => b.id === field.branchId)?.name}
                </span>
                <Input
                  aria-label="Branch price"
                  placeholder="Price"
                  inputMode="decimal"
                  aria-invalid={errors.branchPrices?.[i]?.price ? true : undefined}
                  {...register(`branchPrices.${i}.price`)}
                />
                <Input
                  aria-label="Branch minutes"
                  placeholder="Minutes"
                  inputMode="numeric"
                  aria-invalid={errors.branchPrices?.[i]?.durationMinutes ? true : undefined}
                  {...register(`branchPrices.${i}.durationMinutes`)}
                />
              </div>
            ))}
          </div>
        </fieldset>
      )}

      <Controller
        control={control}
        name="isActive"
        render={({ field }) => (
          <div className="flex items-center gap-2">
            <Checkbox
              id="service-active"
              checked={field.value}
              onCheckedChange={(v) => field.onChange(v === true)}
            />
            <Label htmlFor="service-active" className="font-normal">
              Bookable (inactive services are hidden from booking)
            </Label>
          </div>
        )}
      />
      {failure && <FormAlert>{failure}</FormAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {isNew ? 'Add service' : 'Save'}
        </Button>
      </DialogFooter>
    </form>
  );
}

// --- Categories ----------------------------------------------------------------------

function CategoryList({ canManage }: { canManage: boolean }) {
  const categories = useServiceCategories();
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<ServiceCategory | null>(null);
  const onError = (error: Error) => toast.error(errorMessage(error));

  return (
    <div className="space-y-4">
      {canManage && (
        <form
          className="flex gap-2 sm:w-96"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            create.mutate({ name: name.trim() }, { onSuccess: () => setName(''), onError });
          }}
        >
          <Input
            aria-label="New category name"
            placeholder="e.g. Hair, Nails, Skin"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={create.isPending || !name.trim()}>
            Add
          </Button>
        </form>
      )}
      {categories.isError ? (
        <QueryError error={categories.error} onRetry={() => void categories.refetch()} />
      ) : !categories.data ? (
        <Skeleton className="h-32 w-full" />
      ) : categories.data.length === 0 ? (
        <EmptyState icon={FolderOpen} title="No categories yet" />
      ) : (
        <Card className="divide-y py-0">
          {categories.data.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-4 py-2">
              {canManage ? (
                <Input
                  aria-label={`Rename ${c.name}`}
                  defaultValue={c.name}
                  className="h-9 max-w-xs border-transparent bg-transparent shadow-none hover:border-input"
                  onBlur={(e) => {
                    const next = e.target.value.trim();
                    if (next && next !== c.name)
                      update.mutate({ id: c.id, name: next }, { onError });
                  }}
                />
              ) : (
                <span className="font-medium">{c.name}</span>
              )}
              <span className="ml-auto text-sm text-muted-foreground">
                {c.serviceCount} {c.serviceCount === 1 ? 'service' : 'services'}
              </span>
              {canManage && (
                <Button variant="ghost" size="sm" onClick={() => setDeleting(c)}>
                  Delete
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="Its services stay and become uncategorised."
        confirmLabel="Delete category"
        destructive
        onConfirm={() => deleting && remove.mutate(deleting.id, { onError })}
      />
    </div>
  );
}

// --- Resources ------------------------------------------------------------------------

function ResourceList({ canManage }: { canManage: boolean }) {
  const branches = useSessionStore((s) => s.me?.branches ?? []);
  const resources = useResources();
  const create = useCreateResource();
  const update = useUpdateResource();
  const remove = useDeleteResource();
  const [draft, setDraft] = useState({ name: '', type: 'ROOM' as ResourceType, branchId: '' });
  const [deleting, setDeleting] = useState<Resource | null>(null);
  const onError = (error: Error) => toast.error(errorMessage(error));
  const branchId = draft.branchId || branches[0]?.id || '';

  return (
    <div className="space-y-4">
      {canManage && (
        <form
          className="grid gap-2 sm:grid-cols-[1fr_9rem_12rem_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.name.trim() || !branchId) return;
            create.mutate(
              { branchId, name: draft.name.trim(), type: draft.type },
              { onSuccess: () => setDraft((d) => ({ ...d, name: '' })), onError },
            );
          }}
        >
          <Input
            aria-label="Name"
            placeholder="e.g. Treatment room 1"
            value={draft.name}
            maxLength={100}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
          <NativeSelect
            aria-label="Type"
            value={draft.type}
            onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value as ResourceType }))}
          >
            {RESOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {RESOURCE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Branch"
            value={branchId}
            onChange={(e) => setDraft((d) => ({ ...d, branchId: e.target.value }))}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
          <Button type="submit" disabled={create.isPending || !draft.name.trim()}>
            Add
          </Button>
        </form>
      )}
      {resources.isError ? (
        <QueryError error={resources.error} onRetry={() => void resources.refetch()} />
      ) : !resources.data ? (
        <Skeleton className="h-32 w-full" />
      ) : resources.data.length === 0 ? (
        <EmptyState
          icon={Armchair}
          title="No rooms or equipment yet"
          description="Add them when a service needs a particular room, bed or machine: two bookings can then never share it."
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="hidden sm:table-cell">Branch</TableHead>
                <TableHead>Status</TableHead>
                {canManage && (
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {resources.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell>{RESOURCE_LABEL[r.type]}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {branches.find((b) => b.id === r.branchId)?.name ?? '—'}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={r.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${r.name}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() =>
                              update.mutate({ id: r.id, isActive: !r.isActive }, { onError })
                            }
                          >
                            {r.isActive ? 'Take out of use' : 'Put back in use'}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(r)}>
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="Services stop needing it. Existing appointments keep it."
        confirmLabel="Delete"
        destructive
        onConfirm={() => deleting && remove.mutate(deleting.id, { onError })}
      />
    </div>
  );
}
