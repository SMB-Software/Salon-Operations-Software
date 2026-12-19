'use client';

import type { PlatformTenant } from '@salon/shared';
import { Building2, Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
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
import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import { usePlatformTenants, useSetTenantStatus } from '../api/use-platform';

/** Platform staff: all businesses, with suspension. */
export function PlatformTenantsPanel() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const tenants = usePlatformTenants({ search: search.trim() || undefined, page });
  const canManage = usePermission('platform.tenants.manage');
  const setStatus = useSetTenantStatus();
  const ctx = useFormatContext();
  const [suspending, setSuspending] = useState<PlatformTenant | null>(null);

  const meta = tenants.data?.meta;
  return (
    <div className="space-y-4">
      <div className="relative sm:w-80">
        <Search
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          aria-label="Search businesses"
          placeholder="Search name or address"
          className="pl-9"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {tenants.isError ? (
        <QueryError error={tenants.error} onRetry={() => void tenants.refetch()} />
      ) : !tenants.data ? (
        <Skeleton className="h-64 w-full" />
      ) : tenants.data.items.length === 0 ? (
        <EmptyState icon={Building2} title="No businesses found" />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Business</TableHead>
                <TableHead className="hidden md:table-cell">Owners</TableHead>
                <TableHead className="hidden lg:table-cell">Size</TableHead>
                <TableHead className="hidden lg:table-cell">Created</TableHead>
                <TableHead>Status</TableHead>
                {canManage && (
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenants.data.items.map((tenant) => (
                <TableRow key={tenant.id}>
                  <TableCell>
                    <p className="font-medium">{tenant.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{tenant.slug}</p>
                  </TableCell>
                  <TableCell className="hidden text-sm md:table-cell">
                    {tenant.owners.map((o) => (
                      <p key={o.email}>
                        {o.fullName} <span className="text-muted-foreground">{o.email}</span>
                      </p>
                    ))}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                    {tenant.branchCount} branches · {tenant.memberCount} people
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                    {formatDateTime(tenant.createdAt, ctx, { dateStyle: 'medium' })}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={tenant.status} />
                    {tenant.statusReason && tenant.status !== 'ACTIVE' && (
                      <p className="mt-1 max-w-[12rem] text-xs text-muted-foreground">
                        {tenant.statusReason}
                      </p>
                    )}
                  </TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      {tenant.status === 'ACTIVE' && (
                        <Button variant="outline" size="sm" onClick={() => setSuspending(tenant)}>
                          Suspend
                        </Button>
                      )}
                      {tenant.status === 'SUSPENDED' && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={setStatus.isPending}
                          onClick={() =>
                            setStatus.mutate(
                              { id: tenant.id, status: 'ACTIVE' },
                              {
                                onSuccess: () => toast.success(`${tenant.name} reactivated`),
                                onError: (e) => toast.error(errorMessage(e)),
                              },
                            )
                          }
                        >
                          Reactivate
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">
            Page {meta.page} of {meta.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= meta.totalPages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}

      <SuspendDialog tenant={suspending} onClose={() => setSuspending(null)} />
    </div>
  );
}

function SuspendDialog({
  tenant,
  onClose,
}: {
  tenant: PlatformTenant | null;
  onClose: () => void;
}) {
  const setStatus = useSetTenantStatus();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!tenant) return;
    if (!reason.trim()) {
      setError('Give a reason (seen by platform staff only)');
      return;
    }
    setStatus.mutate(
      { id: tenant.id, status: 'SUSPENDED', reason: reason.trim() },
      {
        onSuccess: () => {
          toast.success(`${tenant.name} suspended`);
          setReason('');
          onClose();
        },
        onError: (e) => setError(errorMessage(e)),
      },
    );
  };

  return (
    <Dialog open={tenant !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Suspend {tenant?.name}?</DialogTitle>
            <DialogDescription>
              Everyone in this business loses access immediately, until you reactivate it. No data
              is deleted.
            </DialogDescription>
          </DialogHeader>
          <FormField id="suspend-reason" label="Reason" error={error}>
            <Textarea
              rows={3}
              maxLength={255}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={setStatus.isPending}>
              {setStatus.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Suspend business
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
