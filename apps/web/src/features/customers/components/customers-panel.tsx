'use client';

import { ChevronLeft, ChevronRight, Plus, Search, TriangleAlert, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { usePermission } from '@/stores/session-store';
import { useCustomers } from '../api/use-customers';
import { CustomerDialog, usePhoneFormatter } from './customer-form';

/** Clients: search by name, phone (any format) or email. */
export function CustomersPanel() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(search.trim());
  const customers = useCustomers({ search: deferred || undefined, page });
  const canManage = usePermission('customers.manage');
  const [adding, setAdding] = useState(false);
  const phone = usePhoneFormatter();
  const meta = customers.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clients"
        description="Profiles, visit history, notes and marketing consent."
        actions={
          canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Add client
            </Button>
          )
        }
      />
      <div className="relative sm:w-80">
        <Search
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          aria-label="Search clients"
          placeholder="Name, mobile or email"
          className="pl-9"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {customers.isError ? (
        <QueryError error={customers.error} onRetry={() => void customers.refetch()} />
      ) : !customers.data ? (
        <Skeleton className="h-64 w-full" />
      ) : customers.data.items.length === 0 ? (
        <EmptyState
          icon={UserRound}
          title={deferred ? 'No matching clients' : 'No clients yet'}
          description={
            deferred
              ? 'Try part of the name or the last digits of the mobile number.'
              : 'Clients are added here or straight from a booking.'
          }
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead className="hidden md:table-cell">Email</TableHead>
                  <TableHead className="hidden lg:table-cell">City</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.data.items.map((customer) => (
                  <TableRow key={customer.id} className="relative">
                    <TableCell className="font-medium">
                      <Link
                        href={`/customers/${customer.id}`}
                        className="after:absolute after:inset-0 hover:underline focus-visible:underline focus-visible:outline-none"
                      >
                        {customer.fullName}
                      </Link>
                      {customer.allergies && (
                        <TriangleAlert
                          className="ml-2 inline size-4 text-warning"
                          aria-label="Has allergies"
                        />
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {phone(customer.phone) ?? '—'}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {customer.email ?? '—'}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">
                      {customer.city ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <span>
                Page {meta.page} of {meta.totalPages}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next page"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </>
      )}

      <CustomerDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
