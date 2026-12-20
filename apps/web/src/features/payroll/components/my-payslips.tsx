'use client';

import { FileText, Printer } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { useMyPayslips } from '../api/use-payroll';
import { PayrollNav } from './payroll-nav';

/** The signed-in person's payslips (locked runs only). */
export function MyPayslips() {
  const ctx = useFormatContext();
  const payslips = useMyPayslips();
  const noProfile =
    payslips.error instanceof ApiError && payslips.error.reason === 'NO_STAFF_PROFILE';
  const fmt = (amount: string) => formatMoney(amount, ctx);

  return (
    <div className="space-y-6">
      <PageHeader title="My payslips" description="Payslips appear once a payroll is locked." />
      <PayrollNav />
      {noProfile ? (
        <EmptyState
          icon={FileText}
          title="Your login is not linked to a staff profile"
          description="Ask an owner or manager to link your login on your staff profile."
        />
      ) : payslips.isError ? (
        <QueryError error={payslips.error} onRetry={() => void payslips.refetch()} />
      ) : !payslips.data ? (
        <Skeleton className="h-48 w-full" />
      ) : payslips.data.length === 0 ? (
        <EmptyState icon={FileText} title="No payslips yet" />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Gross</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {payslips.data.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.runName}</TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">
                    {fmt(p.grossPay)}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {fmt(p.netPay)}
                  </TableCell>
                  <TableCell>
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/payroll/payslips/${p.id}`} target="_blank">
                        <Printer aria-hidden />
                        Payslip
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
