'use client';

import type { AuditLogEntry } from '@salon/shared';
import { ChevronDown, ChevronRight, History, Loader2 } from 'lucide-react';
import { Fragment, useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateTime } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { type AuditFilters, useAuditLog } from '../api/use-settings';

const ENTITY_TYPES: { value: string; label: string }[] = [
  { value: 'tenant', label: 'Business' },
  { value: 'business-settings', label: 'Business settings' },
  { value: 'branch', label: 'Branches' },
  { value: 'member', label: 'Team' },
  { value: 'role', label: 'Roles' },
  { value: 'expense', label: 'Expenses' },
  { value: 'expense-category', label: 'Expense categories' },
  { value: 'report', label: 'Report exports' },
];
const ALL = '__all__';

/** "member.roles-changed" → "Member roles changed". */
export function describeAction(action: string): string {
  const text = action.replace(/[.-]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Settings → Audit log: every change in the business, newest first. Read-only. */
export function AuditLogPanel() {
  const [filters, setFilters] = useState<AuditFilters>({});
  const log = useAuditLog(filters);
  const ctx = useFormatContext();
  const [open, setOpen] = useState<string | null>(null);
  const entries = log.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Entries can&apos;t be edited or deleted, by anyone.
        </p>
        <Select
          value={filters.entityType ?? ALL}
          onValueChange={(v) => setFilters(v === ALL ? {} : { entityType: v })}
        >
          <SelectTrigger className="sm:w-56" aria-label="Filter by area">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Everything</SelectItem>
            {ENTITY_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {log.isError ? (
        <QueryError error={log.error} onRetry={() => void log.refetch()} />
      ) : log.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : entries.length === 0 ? (
        <EmptyState icon={History} title="Nothing recorded yet" />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <span className="sr-only">Details</span>
                </TableHead>
                <TableHead>When</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Who</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <Fragment key={entry.id}>
                  <TableRow>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-expanded={open === entry.id}
                        aria-label="Show details"
                        onClick={() => setOpen(open === entry.id ? null : entry.id)}
                      >
                        {open === entry.id ? <ChevronDown /> : <ChevronRight />}
                      </Button>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(entry.createdAt, ctx)}
                    </TableCell>
                    <TableCell className="font-medium">{describeAction(entry.action)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {entry.actor.name ?? entry.actor.email ?? 'System'}
                    </TableCell>
                  </TableRow>
                  {open === entry.id && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell />
                      <TableCell colSpan={3}>
                        <AuditDetails entry={entry} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {log.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            onClick={() => void log.fetchNextPage()}
            disabled={log.isFetchingNextPage}
          >
            {log.isFetchingNextPage && <Loader2 className="animate-spin" aria-hidden />}
            Load older entries
          </Button>
        </div>
      )}
    </div>
  );
}

function AuditDetails({ entry }: { entry: AuditLogEntry }) {
  const block = (label: string, value: unknown) =>
    value ? (
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-medium text-muted-foreground uppercase">{label}</p>
        <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs">
          {JSON.stringify(value, null, 2)}
        </pre>
      </div>
    ) : null;
  return (
    <div className="space-y-3 py-1">
      <div className="grid gap-3 md:grid-cols-2">
        {block('Before', entry.before)}
        {block('After', entry.after)}
        {block('Details', entry.metadata)}
      </div>
      <p className="font-mono text-[11px] text-muted-foreground">
        {entry.entityType} {entry.entityId ?? ''} · request {entry.requestId ?? '—'} ·{' '}
        {entry.ipAddress ?? '—'}
      </p>
    </div>
  );
}
