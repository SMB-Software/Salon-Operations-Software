'use client';

import type { PayrollItem } from '@salon/shared';
import { Printer } from 'lucide-react';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { usePayslip } from '../api/use-payroll';

/**
 * A printable payslip (A4 or thermal, browser print like receipts). Drafts
 * are watermarked: only a locked payroll is final.
 */
export function PayslipView({ id }: { id: string }) {
  const payslip = usePayslip(id);
  const base = useFormatContext();

  if (payslip.isError) {
    return <QueryError error={payslip.error} onRetry={() => void payslip.refetch()} />;
  }
  if (!payslip.data) return <Skeleton className="mx-auto h-[36rem] w-full max-w-xl" />;

  const { payroll, run, business, branchName } = payslip.data;
  const fmt = (amount: string) => formatMoney(amount, { ...base, currency: run.currencyCode });
  const section = (title: string, items: PayrollItem[], total?: [string, string]) =>
    items.length > 0 && (
      <section className="space-y-1">
        <h2 className="font-sans text-xs font-semibold tracking-wide uppercase">{title}</h2>
        <dl className="space-y-0.5">
          {items.map((item) => (
            <div key={item.id} className="flex justify-between gap-4">
              <dt>
                {item.name}
                {item.rate && item.baseAmount && (
                  <span className="text-muted-foreground">
                    {' '}
                    ({Number(item.rate)}% of {fmt(item.baseAmount)})
                  </span>
                )}
              </dt>
              <dd className="tabular-nums">{fmt(item.amount)}</dd>
            </div>
          ))}
          {total && (
            <div className="flex justify-between gap-4 border-t pt-1 font-semibold">
              <dt>{total[0]}</dt>
              <dd className="tabular-nums">{fmt(total[1])}</dd>
            </div>
          )}
        </dl>
      </section>
    );

  return (
    <div className="space-y-4">
      <div className="flex justify-center gap-2 print:hidden">
        <Button onClick={() => window.print()}>
          <Printer aria-hidden />
          Print
        </Button>
      </div>
      <article
        className="receipt relative mx-auto w-full max-w-xl space-y-5 rounded-lg border bg-card p-6 text-sm text-card-foreground print:max-w-none print:border-0 print:p-0"
        aria-label={`Payslip ${payroll.employeeName} ${run.name}`}
      >
        {run.status !== 'LOCKED' && (
          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-1.5 text-center font-medium text-warning">
            {run.status === 'DRAFT' ? 'Draft' : 'Approved, not yet final'}: figures may change
          </p>
        )}
        <header className="flex flex-wrap justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold">{business.name}</h1>
            {business.legalName && business.legalName !== business.name && (
              <p>{business.legalName}</p>
            )}
            {business.addressLines.map((line) => (
              <p key={line} className="text-muted-foreground">
                {line}
              </p>
            ))}
          </div>
          <div className="text-right">
            <p className="text-base font-semibold">Payslip</p>
            <p>{run.name}</p>
            <p className="text-muted-foreground">
              {run.startDate} – {run.endDate}
            </p>
          </div>
        </header>
        <div className="rounded-md bg-muted/50 px-3 py-2 print:bg-transparent print:px-0">
          <p className="font-semibold">{payroll.employeeName}</p>
          <p className="text-muted-foreground">
            {[payroll.jobTitle, branchName].filter(Boolean).join(' · ')}
          </p>
        </div>
        {section(
          'Earnings',
          payroll.items.filter((i) => i.type === 'EARNING'),
          ['Gross pay', payroll.grossPay],
        )}
        {section(
          'Deductions',
          payroll.items.filter((i) => i.type === 'DEDUCTION'),
          ['Total deductions', payroll.totalDeductions],
        )}
        <div className="flex justify-between border-y py-2 text-base font-semibold">
          <span>Net pay</span>
          <span className="tabular-nums">{fmt(payroll.netPay)}</span>
        </div>
        {section(
          'Paid by the employer (not deducted)',
          payroll.items.filter((i) => i.type === 'EMPLOYER_CONTRIBUTION'),
        )}
      </article>
    </div>
  );
}
