'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { Branch } from '@salon/shared';
import { Loader2, MapPin, MoreHorizontal, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { StatusBadge } from '@/components/shared/status-badge';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { applyServerErrors, errorMessage } from '@/lib/form-errors';
import { usePermission } from '@/stores/session-store';
import { BranchHoursDialog } from './branch-hours-dialog';
import {
  useBranches,
  useCreateBranch,
  useDeleteBranch,
  useSetBranchStatus,
  useUpdateBranch,
} from '../api/use-settings';

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const branchSchema = z.object({
  name: z.string().trim().min(1, 'Enter the branch name').max(150),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,16}$/, 'Up to 16 letters, digits or dashes'),
  phone: z
    .string()
    .trim()
    .regex(/^(\+[1-9]\d{6,14})?$/, 'Use international format, e.g. +94112345678')
    .transform((v) => v || null),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email address')
    .transform((v) => v || null),
  addressLine1: optional(200),
  city: optional(100),
});

/** Settings → Branches. */
export function BranchesPanel() {
  const [search, setSearch] = useState('');
  const branches = useBranches({ search: search.trim() || undefined });
  const canManage = usePermission('branches.manage');
  const [editing, setEditing] = useState<Branch | 'new' | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-72">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search branches"
            placeholder="Search name, code or city"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {canManage && (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            Add branch
          </Button>
        )}
      </div>

      {branches.isError ? (
        <QueryError error={branches.error} onRetry={() => void branches.refetch()} />
      ) : !branches.data ? (
        <Skeleton className="h-48 w-full" />
      ) : branches.data.items.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title={search ? 'No matching branches' : 'No branches yet'}
          description={search ? 'Try another search.' : undefined}
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Branch</TableHead>
                <TableHead>Code</TableHead>
                <TableHead className="hidden md:table-cell">City</TableHead>
                <TableHead>Status</TableHead>
                {canManage && (
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {branches.data.items.map((branch) => (
                <TableRow key={branch.id}>
                  <TableCell className="font-medium">{branch.name}</TableCell>
                  <TableCell className="font-mono text-xs">{branch.code}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {branch.city ?? '—'}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={branch.status} />
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <BranchActions branch={branch} onEdit={() => setEditing(branch)} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <BranchDialog editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function BranchActions({ branch, onEdit }: { branch: Branch; onEdit: () => void }) {
  const setStatus = useSetBranchStatus();
  const remove = useDeleteBranch();
  const [confirm, setConfirm] = useState<'deactivate' | 'delete' | null>(null);
  const [hours, setHours] = useState(false);
  const canSetHours = usePermission('settings.manage');
  const active = branch.status === 'ACTIVE';

  const run = (action: 'deactivate' | 'activate' | 'delete') => {
    const done = {
      onSuccess: () =>
        toast.success(
          action === 'delete'
            ? `${branch.name} deleted`
            : `${branch.name} ${action === 'activate' ? 'reopened' : 'closed'}`,
        ),
      onError: (error: Error) => toast.error(errorMessage(error)),
    };
    if (action === 'delete') remove.mutate(branch.id, done);
    else setStatus.mutate({ id: branch.id, active: action === 'activate' }, done);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${branch.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
          {canSetHours && (
            <DropdownMenuItem onSelect={() => setHours(true)}>Opening hours</DropdownMenuItem>
          )}
          {active ? (
            <DropdownMenuItem onSelect={() => setConfirm('deactivate')}>
              Close branch
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem onSelect={() => run('activate')}>Reopen branch</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm('delete')}>
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {hours && <BranchHoursDialog branch={branch} onClose={() => setHours(false)} />}
      <ConfirmDialog
        open={confirm === 'deactivate'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Close ${branch.name}?`}
        description="Staff limited to this branch can't work in it until you reopen it. Nothing is deleted."
        confirmLabel="Close branch"
        onConfirm={() => run('deactivate')}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Delete ${branch.name}?`}
        description={`The branch disappears from lists. Its code ${branch.code} stays reserved and can't be reused.`}
        confirmLabel="Delete branch"
        destructive
        onConfirm={() => run('delete')}
      />
    </>
  );
}

function BranchDialog({
  editing,
  onClose,
}: {
  editing: Branch | 'new' | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={editing !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {editing && (
          <BranchForm
            key={editing === 'new' ? 'new' : editing.id}
            editing={editing}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Mounted fresh for each branch (keyed), so it starts from that branch's values. */
function BranchForm({ editing, onClose }: { editing: Branch | 'new'; onClose: () => void }) {
  const create = useCreateBranch();
  const update = useUpdateBranch();
  const isNew = editing === 'new';
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(branchSchema),
    defaultValues: isNew
      ? { name: '', code: '', phone: '', email: '', addressLine1: '', city: '' }
      : {
          name: editing.name,
          code: editing.code,
          phone: editing.phone ?? '',
          email: editing.email ?? '',
          addressLine1: editing.addressLine1 ?? '',
          city: editing.city ?? '',
        },
  });

  const pending = create.isPending || update.isPending;
  const onSubmit = handleSubmit((values) => {
    const options = {
      onSuccess: () => {
        toast.success(isNew ? `${values.name} added` : 'Branch saved');
        onClose();
      },
      onError: (error: Error) =>
        setFailure(applyServerErrors(error, setError, ['name', 'code', 'phone', 'email', 'city'])),
    };
    if (isNew) create.mutate(values, options);
    else {
      const { code: _code, ...changes } = values;
      update.mutate({ id: editing.id, ...changes }, options);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{isNew ? 'Add a branch' : 'Edit branch'}</DialogTitle>
        <DialogDescription>
          {isNew
            ? 'The code is permanent and appears on receipts.'
            : 'The branch code cannot change.'}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="branch-name" label="Name" error={errors.name?.message}>
          <Input {...register('name')} />
        </FormField>
        <FormField id="branch-code" label="Code" error={errors.code?.message}>
          <Input className="uppercase" maxLength={16} disabled={!isNew} {...register('code')} />
        </FormField>
        <FormField id="branch-phone" label="Phone" error={errors.phone?.message}>
          <Input type="tel" placeholder="+94112345678" {...register('phone')} />
        </FormField>
        <FormField id="branch-email" label="Email" error={errors.email?.message}>
          <Input type="email" {...register('email')} />
        </FormField>
        <FormField id="branch-address" label="Address" error={errors.addressLine1?.message}>
          <Input {...register('addressLine1')} />
        </FormField>
        <FormField id="branch-city" label="City" error={errors.city?.message}>
          <Input {...register('city')} />
        </FormField>
      </div>
      {failure && <FormAlert>{failure}</FormAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {isNew ? 'Add branch' : 'Save'}
        </Button>
      </DialogFooter>
    </form>
  );
}
