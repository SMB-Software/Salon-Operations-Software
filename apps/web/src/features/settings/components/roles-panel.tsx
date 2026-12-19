'use client';

import type { PermissionInfo, Role } from '@salon/shared';
import { Crown, Loader2, Lock, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Textarea } from '@/components/ui/textarea';
import { errorMessage } from '@/lib/form-errors';
import { usePermission, useSessionPermissions } from '@/stores/session-store';
import {
  useCreateRole,
  useDeleteRole,
  usePermissionCatalog,
  useRoles,
  useUpdateRole,
} from '../api/use-settings';
import { PermissionMatrix } from './permission-matrix';

/** Settings → Roles: system roles (read-only) and custom roles with their permissions. */
export function RolesPanel() {
  const roles = useRoles();
  const canManage = usePermission('roles.manage');
  const [editing, setEditing] = useState<Role | 'new' | null>(null);

  if (roles.isError) return <QueryError error={roles.error} onRetry={() => void roles.refetch()} />;
  if (!roles.data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          A person&apos;s permissions are everything their roles allow. System roles are ready-made;
          add your own for anything else.
        </p>
        {canManage && (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            New role
          </Button>
        )}
      </div>
      {roles.data.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No roles" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {roles.data.map((role) => (
            <Card key={role.id} className="gap-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  {role.isOwner ? (
                    <Crown className="size-4 text-highlight" aria-hidden />
                  ) : role.isSystem ? (
                    <Lock className="size-4 text-muted-foreground" aria-hidden />
                  ) : null}
                  {role.name}
                </CardTitle>
                <CardDescription>{role.description ?? 'Custom role'}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="muted">
                    {role.isOwner ? 'Every permission' : `${role.permissions.length} permissions`}
                  </Badge>
                  <Badge variant="outline">
                    {role.memberCount} {role.memberCount === 1 ? 'person' : 'people'}
                  </Badge>
                </div>
                <Button variant="outline" size="sm" onClick={() => setEditing(role)}>
                  {canManage && !role.isSystem ? 'Edit' : 'View'}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <RoleDialog editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function RoleDialog({ editing, onClose }: { editing: Role | 'new' | null; onClose: () => void }) {
  const catalog = usePermissionCatalog();
  return (
    <Dialog open={editing !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        {editing &&
          (catalog.isError ? (
            <QueryError error={catalog.error} onRetry={() => void catalog.refetch()} />
          ) : !catalog.data ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <RoleForm
              key={editing === 'new' ? 'new' : editing.id}
              role={editing === 'new' ? null : editing}
              catalog={catalog.data}
              onClose={onClose}
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}

/** Mounted fresh for each role (keyed), starting from its saved values. */
function RoleForm({
  role,
  catalog,
  onClose,
}: {
  role: Role | null;
  catalog: PermissionInfo[];
  onClose: () => void;
}) {
  const mine = useSessionPermissions();
  const canManage = usePermission('roles.manage');
  const create = useCreateRole();
  const update = useUpdateRole();
  const remove = useDeleteRole();
  const isNew = role === null;
  const readOnly = !canManage || Boolean(role?.isSystem);

  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [permissions, setPermissions] = useState<Set<string>>(
    () => new Set(role?.isOwner ? catalog.map((p) => p.key) : role?.permissions),
  );
  const [nameError, setNameError] = useState<string | undefined>();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error ?? remove.error;

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (readOnly) return;
    if (!name.trim()) {
      setNameError('Enter a name');
      return;
    }
    const body = {
      name: name.trim(),
      description: description.trim() || null,
      permissions: [...permissions],
    };
    const done = {
      onSuccess: () => {
        toast.success(isNew ? `${body.name} created` : `${body.name} saved`);
        onClose();
      },
    };
    if (isNew) create.mutate(body, done);
    else update.mutate({ id: role.id, ...body }, done);
  };

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="grid gap-5">
        <DialogHeader>
          <DialogTitle>{isNew ? 'New role' : role.name}</DialogTitle>
          <DialogDescription>
            {role?.isOwner
              ? 'Owners always hold every permission. This role cannot be changed.'
              : role?.isSystem
                ? 'A system role: its permissions are fixed. Create a custom role to adjust them.'
                : 'You can only grant permissions you hold yourself.'}
          </DialogDescription>
        </DialogHeader>
        {!readOnly && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="role-name" label="Name" error={nameError}>
              <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <FormField id="role-description" label="Description (optional)">
              <Textarea
                rows={1}
                value={description}
                maxLength={255}
                onChange={(e) => setDescription(e.target.value)}
              />
            </FormField>
          </div>
        )}
        <PermissionMatrix
          catalog={catalog}
          value={permissions}
          onChange={setPermissions}
          grantable={mine ?? new Set()}
          readOnly={readOnly}
        />
        {error && <FormAlert>{errorMessage(error)}</FormAlert>}
        <DialogFooter className="sm:justify-between">
          <div>
            {role && !readOnly && (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={role.memberCount > 0}
                title={role.memberCount > 0 ? 'Remove it from everyone first' : undefined}
                onClick={() => setConfirmDelete(true)}
              >
                Delete role
              </Button>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly && (
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />}
                {isNew ? 'Create role' : 'Save'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </form>
      {role && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={`Delete ${role.name}?`}
          description="This can't be undone."
          confirmLabel="Delete role"
          destructive
          onConfirm={() =>
            remove.mutate(role.id, {
              onSuccess: () => {
                toast.success(`${role.name} deleted`);
                onClose();
              },
            })
          }
        />
      )}
    </>
  );
}
