'use client';

import type { Member } from '@salon/shared';
import { Loader2, MoreHorizontal, Search, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { StatusBadge } from '@/components/shared/status-badge';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { errorMessage } from '@/lib/form-errors';
import { usePermission, useSessionStore } from '@/stores/session-store';
import {
  type AccessInput,
  useBranches,
  useInviteMember,
  useMembers,
  useRemoveMember,
  useResendInvitation,
  useRevokeInvitation,
  useRoles,
  useSetMemberStatus,
  useUpdateMemberAccess,
} from '../api/use-settings';

/** Settings → Team: members, invitations and their access. */
export function TeamPanel() {
  const [search, setSearch] = useState('');
  const members = useMembers({ search: search.trim() || undefined });
  const canManage = usePermission('users.manage');
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-72">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search team"
            placeholder="Search name or email"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {canManage && (
          <Button onClick={() => setInviting(true)}>
            <UserPlus aria-hidden />
            Invite someone
          </Button>
        )}
      </div>

      {members.isError ? (
        <QueryError error={members.error} onRetry={() => void members.refetch()} />
      ) : !members.data ? (
        <Skeleton className="h-48 w-full" />
      ) : members.data.items.length === 0 ? (
        <EmptyState icon={Users} title={search ? 'No matching people' : 'No team members yet'} />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead className="hidden md:table-cell">Branches</TableHead>
                <TableHead>Status</TableHead>
                {canManage && (
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.data.items.map((member) => (
                <TableRow key={member.userId}>
                  <TableCell>
                    <p className="font-medium">{member.fullName}</p>
                    <p className="text-xs text-muted-foreground">{member.email}</p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {member.roles.map((role) => (
                        <Badge key={role.id} variant="secondary">
                          {role.name}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {member.allBranches
                      ? 'All branches'
                      : member.branches.map((b) => b.name).join(', ')}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={member.status} />
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <MemberActions member={member} onEdit={() => setEditing(member)} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <InviteDialog open={inviting} onClose={() => setInviting(false)} />
      <AccessDialog member={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function MemberActions({ member, onEdit }: { member: Member; onEdit: () => void }) {
  const selfId = useSessionStore((s) => s.me?.user.id);
  const setStatus = useSetMemberStatus();
  const resend = useResendInvitation();
  const revoke = useRevokeInvitation();
  const remove = useRemoveMember();
  const [confirm, setConfirm] = useState<'remove' | 'revoke' | 'suspend' | null>(null);

  // You can't change your own access (another manager has to).
  if (member.userId === selfId) return null;

  const report = (success: string) => ({
    onSuccess: () => toast.success(success),
    onError: (error: Error) => toast.error(errorMessage(error)),
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${member.fullName}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>Edit access</DropdownMenuItem>
          {member.status === 'INVITED' && (
            <DropdownMenuItem
              onSelect={() => resend.mutate(member.userId, report('Invitation sent again'))}
            >
              Resend invitation
            </DropdownMenuItem>
          )}
          {member.status === 'ACTIVE' && (
            <DropdownMenuItem onSelect={() => setConfirm('suspend')}>Suspend</DropdownMenuItem>
          )}
          {member.status === 'SUSPENDED' && (
            <DropdownMenuItem
              onSelect={() =>
                setStatus.mutate(
                  { userId: member.userId, active: true },
                  report(`${member.fullName} reactivated`),
                )
              }
            >
              Reactivate
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setConfirm(member.status === 'INVITED' ? 'revoke' : 'remove')}
          >
            {member.status === 'INVITED' ? 'Cancel invitation' : 'Remove from business'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirm === 'suspend'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Suspend ${member.fullName}?`}
        description="They are signed out of this business at once and can't sign in to it until reactivated."
        confirmLabel="Suspend"
        onConfirm={() =>
          setStatus.mutate(
            { userId: member.userId, active: false },
            report(`${member.fullName} suspended`),
          )
        }
      />
      <ConfirmDialog
        open={confirm === 'remove'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Remove ${member.fullName}?`}
        description="They lose access to this business. Their past work stays in your records."
        confirmLabel="Remove"
        destructive
        onConfirm={() => remove.mutate(member.userId, report(`${member.fullName} removed`))}
      />
      <ConfirmDialog
        open={confirm === 'revoke'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Cancel this invitation?"
        description={`The link sent to ${member.email} stops working.`}
        confirmLabel="Cancel invitation"
        destructive
        onConfirm={() => revoke.mutate(member.userId, report('Invitation cancelled'))}
      />
    </>
  );
}

// --- Access (roles + branches) ----------------------------------------------------

interface AccessState {
  roleIds: string[];
  allBranches: boolean;
  branchIds: string[];
}

function validateAccess(access: AccessState): string | null {
  if (!access.roleIds.length) return 'Choose at least one role';
  if (!access.allBranches && !access.branchIds.length) return 'Choose at least one branch';
  return null;
}

function toAccessInput(access: AccessState): AccessInput {
  return access.allBranches
    ? { roleIds: access.roleIds, allBranches: true }
    : { roleIds: access.roleIds, allBranches: false, branchIds: access.branchIds };
}

function toggle(list: string[], id: string, on: boolean): string[] {
  return on ? [...new Set([...list, id])] : list.filter((x) => x !== id);
}

/** Role and branch pickers, shared by the invite and edit dialogs. */
function AccessFields({
  value,
  onChange,
}: {
  value: AccessState;
  onChange: (next: AccessState) => void;
}) {
  const roles = useRoles();
  const branches = useBranches({ status: 'ACTIVE' });
  const branchLimited = useSessionStore((s) => s.me?.branchAccess !== 'ALL');

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Roles</legend>
        {roles.isError && <FormAlert>{errorMessage(roles.error)}</FormAlert>}
        {roles.data?.map((role) => (
          <div key={role.id} className="flex items-start gap-2">
            <Checkbox
              id={`role-${role.id}`}
              checked={value.roleIds.includes(role.id)}
              onCheckedChange={(on) =>
                onChange({ ...value, roleIds: toggle(value.roleIds, role.id, on === true) })
              }
            />
            <Label htmlFor={`role-${role.id}`} className="leading-tight font-normal">
              {role.name}
              {role.description && (
                <span className="block text-xs text-muted-foreground">{role.description}</span>
              )}
            </Label>
          </div>
        ))}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Branches</legend>
        {!branchLimited && (
          <div className="flex items-center gap-2">
            <Checkbox
              id="all-branches"
              checked={value.allBranches}
              onCheckedChange={(on) => onChange({ ...value, allBranches: on === true })}
            />
            <Label htmlFor="all-branches" className="font-normal">
              All branches, including future ones
            </Label>
          </div>
        )}
        {(!value.allBranches || branchLimited) &&
          branches.data?.items.map((branch) => (
            <div key={branch.id} className="flex items-center gap-2">
              <Checkbox
                id={`branch-${branch.id}`}
                checked={value.branchIds.includes(branch.id)}
                onCheckedChange={(on) =>
                  onChange({ ...value, branchIds: toggle(value.branchIds, branch.id, on === true) })
                }
              />
              <Label htmlFor={`branch-${branch.id}`} className="font-normal">
                {branch.name}{' '}
                <span className="font-mono text-xs text-muted-foreground">{branch.code}</span>
              </Label>
            </div>
          ))}
      </fieldset>
    </div>
  );
}

const inviteSchema = z.object({
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  fullName: z.string().trim().min(1, 'Enter their name').max(150),
});

function InviteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        {open && <InviteForm onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** Mounted fresh on every open, so it always starts empty. */
function InviteForm({ onClose }: { onClose: () => void }) {
  const invite = useInviteMember();
  const branchLimited = useSessionStore((s) => s.me?.branchAccess !== 'ALL');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [access, setAccess] = useState<AccessState>({
    roleIds: [],
    allBranches: !branchLimited,
    branchIds: [],
  });
  const [errors, setErrors] = useState<{ email?: string; fullName?: string; access?: string }>({});

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = inviteSchema.safeParse({ email, fullName });
    const fieldErrors = parsed.success ? {} : z.flattenError(parsed.error).fieldErrors;
    const accessError = validateAccess(access);
    setErrors({
      email: fieldErrors.email?.[0],
      fullName: fieldErrors.fullName?.[0],
      access: accessError ?? undefined,
    });
    if (!parsed.success || accessError) return;
    invite.mutate(
      { ...parsed.data, ...toAccessInput(access) },
      {
        onSuccess: () => {
          toast.success(`Invitation sent to ${parsed.data.email}`);
          onClose();
        },
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Invite someone</DialogTitle>
        <DialogDescription>
          They get an email link to join. Links expire after 3 days.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="invite-name" label="Name" error={errors.fullName}>
          <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </FormField>
        <FormField id="invite-email" label="Email" error={errors.email}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
      </div>
      <AccessFields value={access} onChange={setAccess} />
      {errors.access && <FormAlert>{errors.access}</FormAlert>}
      {invite.error && <FormAlert>{errorMessage(invite.error)}</FormAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={invite.isPending}>
          {invite.isPending && <Loader2 className="animate-spin" aria-hidden />}
          Send invitation
        </Button>
      </DialogFooter>
    </form>
  );
}

function AccessDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  return (
    <Dialog open={member !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        {member && <AccessForm key={member.userId} member={member} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** Mounted fresh for each member (keyed), starting from their current access. */
function AccessForm({ member, onClose }: { member: Member; onClose: () => void }) {
  const update = useUpdateMemberAccess();
  const [access, setAccess] = useState<AccessState>({
    roleIds: member.roles.map((r) => r.id),
    allBranches: member.allBranches,
    branchIds: member.branches.map((b) => b.id),
  });
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const invalid = validateAccess(access);
    setError(invalid);
    if (invalid) return;
    update.mutate(
      { userId: member.userId, ...toAccessInput(access) },
      {
        onSuccess: () => {
          toast.success(`${member.fullName}'s access saved`);
          onClose();
        },
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Access for {member.fullName}</DialogTitle>
        <DialogDescription>
          Changes apply on their next action. You can only grant permissions and branches you have
          yourself.
        </DialogDescription>
      </DialogHeader>
      <AccessFields value={access} onChange={setAccess} />
      {error && <FormAlert>{error}</FormAlert>}
      {update.error && <FormAlert>{errorMessage(update.error)}</FormAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={update.isPending}>
          {update.isPending && <Loader2 className="animate-spin" aria-hidden />}
          Save access
        </Button>
      </DialogFooter>
    </form>
  );
}
