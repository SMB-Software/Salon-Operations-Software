'use client';

import { compareMoney, sumMoney } from '@salon/shared';
import { Printer } from 'lucide-react';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { useReceipt } from '../api/use-sales';
import { discountRows } from '../lib/invoice';
import { formatVoucherCode } from './sales-badges';

/**
 * A printable receipt (G-14: printed from the browser, no server PDF). The
 * page prints on its own: 80 mm thermal paper or A4 alike (print CSS in
 * globals.css hides everything but `.receipt`).
 */
export function ReceiptView({ id }: { id: string }) {
  const receipt = useReceipt(id);
  const base = useFormatContext();

  if (receipt.isError) {
    return <QueryError error={receipt.error} onRetry={() => void receipt.refetch()} />;
  }
  if (!receipt.data) return <Skeleton className="mx-auto h-[32rem] w-full max-w-sm" />;

  const { invoice, business, branch } = receipt.data;
  const ctx = { ...base, currency: invoice.currencyCode, timeZone: receipt.data.timezone };
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const rows: [string, string][] = [['Subtotal', invoice.subtotal]];
  for (const [label, amount] of discountRows(invoice)) rows.push([label, `-${amount}`]);
  if (compareMoney(invoice.serviceChargeTotal, '0') > 0) {
    rows.push([
      `Service charge ${Number(invoice.serviceChargeRate ?? 0)}%`,
      invoice.serviceChargeTotal,
    ]);
  }
  for (const tax of invoice.taxSummary) rows.push([`${tax.name} ${Number(tax.rate)}%`, tax.amount]);
  const change = sumMoney(invoice.payments.map((p) => p.changeAmount ?? '0'));

  return (
    <div className="space-y-4">
      <div className="flex justify-center gap-2 print:hidden">
        <Button onClick={() => window.print()}>
          <Printer aria-hidden />
          Print
        </Button>
      </div>
      <article
        className="receipt mx-auto w-full max-w-sm space-y-4 rounded-lg border bg-card p-6 font-mono text-sm text-card-foreground print:max-w-none print:border-0 print:p-0"
        aria-label={`Receipt ${invoice.number}`}
      >
        <header className="space-y-0.5 text-center">
          <h1 className="font-sans text-lg font-semibold">{business.name}</h1>
          {business.legalName && business.legalName !== business.name && (
            <p>{business.legalName}</p>
          )}
          <p>{branch.name}</p>
          {(branch.address.length ? branch.address : business.address).map((line) => (
            <p key={line}>{line}</p>
          ))}
          {(branch.phone ?? business.phone) && <p>{branch.phone ?? business.phone}</p>}
          {business.taxRegistrationNumber && <p>Tax reg. {business.taxRegistrationNumber}</p>}
          {business.registrationNumber && <p>Reg. {business.registrationNumber}</p>}
        </header>

        <div className="border-y border-dashed py-2 text-center">
          <p className="font-sans font-semibold">
            {invoice.status === 'VOID' ? 'VOID — ' : ''}
            {business.taxRegistrationNumber ? 'Tax invoice' : 'Invoice'} {invoice.number}
          </p>
          <p>{formatDateTime(invoice.issuedAt, ctx)}</p>
          {(invoice.customer || invoice.guestName) && (
            <p>Client: {invoice.customer?.fullName ?? invoice.guestName}</p>
          )}
          {invoice.issuedBy.name && <p>Served by {invoice.issuedBy.name}</p>}
        </div>

        <table className="w-full">
          <tbody>
            {invoice.items.map((item) => (
              <tr key={item.id} className="align-top">
                <td className="py-0.5 pr-2">
                  {item.description}
                  {Number(item.quantity) !== 1 && (
                    <span className="block text-xs">
                      {Number(item.quantity)} × {fmt(item.unitPrice)}
                    </span>
                  )}
                  {item.giftVoucher && (
                    <span className="block text-xs">
                      Code {formatVoucherCode(item.giftVoucher.code)}
                    </span>
                  )}
                  {item.packageRedemption && (
                    <span className="block text-xs">
                      Package session · {item.packageRedemption.packageName}
                    </span>
                  )}
                </td>
                <td className="py-0.5 text-right whitespace-nowrap">
                  {/* Before discounts, as the subtotal adds them up. */}
                  {fmt((Number(item.quantity) * Number(item.unitPrice)).toFixed(2))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="space-y-0.5 border-t border-dashed pt-2">
          {rows.map(([label, amount]) => (
            <div key={label} className="flex justify-between gap-2">
              <dt>{label}</dt>
              <dd>{amount.startsWith('-') ? `-${fmt(amount.slice(1))}` : fmt(amount)}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-2 font-sans text-base font-semibold">
            <dt>Total</dt>
            <dd>{fmt(invoice.total)}</dd>
          </div>
          {compareMoney(invoice.tipTotal, '0') > 0 && (
            <div className="flex justify-between gap-2">
              <dt>Tips</dt>
              <dd>{fmt(invoice.tipTotal)}</dd>
            </div>
          )}
          {invoice.pricesIncludeTax && <p className="text-xs">Prices include tax.</p>}
          {invoice.loyaltyPointsEarned > 0 && (
            <p className="text-xs">Points earned: {invoice.loyaltyPointsEarned}</p>
          )}
        </dl>

        {invoice.payments.length > 0 && (
          <dl className="space-y-0.5 border-t border-dashed pt-2">
            {invoice.payments.map((p) => (
              <div key={p.id} className="flex justify-between gap-2">
                <dt>
                  {p.kind === 'REFUND' ? 'Refund ' : ''}
                  {p.methodName}
                  {p.tenderedAmount && ` (tendered ${fmt(p.tenderedAmount)})`}
                </dt>
                <dd>{p.kind === 'REFUND' ? `-${fmt(p.amount)}` : fmt(p.amount)}</dd>
              </div>
            ))}
            {compareMoney(change, '0') > 0 && (
              <div className="flex justify-between gap-2">
                <dt>Change</dt>
                <dd>{fmt(change)}</dd>
              </div>
            )}
            {invoice.status === 'ISSUED' && (
              <div className="flex justify-between gap-2 font-semibold">
                <dt>Balance due</dt>
                <dd>{fmt(invoice.balanceDue)}</dd>
              </div>
            )}
          </dl>
        )}

        {invoice.creditNotes.map((note) => (
          <p key={note.id} className="text-xs">
            Credit note {note.number}: -{fmt(note.total)} ({note.reason})
          </p>
        ))}

        <footer className="space-y-0.5 border-t border-dashed pt-2 text-center text-xs">
          {business.footer && <p className="whitespace-pre-line">{business.footer}</p>}
          {business.website && <p>{business.website}</p>}
          <p>Thank you</p>
        </footer>
      </article>
    </div>
  );
}
