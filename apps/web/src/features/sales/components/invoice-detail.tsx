'use client';

import {
  compareMoney,
  type Invoice,
  isMoney,
  isPositiveQuantity,
  type PaymentMethod,
  subtractMoney,
  sumMoney,
} from '@salon/shared';
import { ArrowLeft, Ban, CreditCard, Loader2, Printer, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  newIdempotencyKey,
  useAddPayments,
  useCheckoutSettings,
  useInvoice,
  useRefundInvoice,
  useVoidInvoice,
} from '../api/use-sales';
import { useLoyaltyAccount, useLoyaltyProgram } from '@/features/loyalty/api/use-loyalty';
import { discountRows } from '../lib/invoice';
import { useUsableDeposits } from '@/features/online-booking/api/use-online-booking';
import { PaymentDialog } from './payment-dialog';
import { formatVoucherCode, InvoiceStatusBadge } from './sales-badges';

/** An invoice: lines, taxes, payments and credit notes, with pay / void / refund. */
export function InvoiceDetail({ id }: { id: string }) {
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const invoice = useInvoice(id);
  const settings = useCheckoutSettings(invoice.data?.branchId ?? null);
  const canSell = usePermission('sales.create');
  const canVoid = usePermission('sales.void');
  const canRefund = usePermission('sales.refund');
  const addPayments = useAddPayments();
  const [paying, setPaying] = useState<{ key: string } | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [refunding, setRefunding] = useState(false);
  // Loyalty points pay only for the invoice's client, while the programme is on.
  const program = useLoyaltyProgram({ enabled: canSell });
  const account = useLoyaltyAccount(invoice.data?.customer?.id ?? null, {
    enabled: Boolean(paying) && program.data?.isEnabled === true,
  });
  // Paid online deposits pay only for the invoice's client (Phase 9).
  const deposits = useUsableDeposits(invoice.data?.customer?.id ?? null, Boolean(paying));
  const points =
    program.data?.isEnabled && account.data
      ? {
          balance: account.data.balance,
          pointValue: program.data.pointValue,
          minRedeemPoints: program.data.minRedeemPoints,
        }
      : null;

  if (invoice.isError) {
    return <QueryError error={invoice.error} onRetry={() => void invoice.refetch()} />;
  }
  if (!invoice.data) return <Skeleton className="h-96 w-full" />;
  const inv = invoice.data;
  const refundable = inv.items.some(
    (i) => i.type !== 'GIFT_VOUCHER' && compareMoney(i.lineTotal, i.refundedAmount) > 0,
  );

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2" asChild>
          <Link href="/sales">
            <ArrowLeft aria-hidden />
            Invoices
          </Link>
        </Button>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h1 className="flex flex-wrap items-center gap-3 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              {inv.number}
              <InvoiceStatusBadge status={inv.status} />
            </h1>
            <p className="text-sm text-muted-foreground">
              {inv.customer ? (
                <Link href={`/customers/${inv.customer.id}`} className="hover:underline">
                  {inv.customer.fullName}
                </Link>
              ) : (
                (inv.guestName ?? 'Walk-in')
              )}{' '}
              · {formatDateTime(inv.issuedAt, ctx)} · by {inv.issuedBy.name ?? '—'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href={`/sales/invoices/${inv.id}/receipt`} target="_blank">
                <Printer aria-hidden />
                Receipt
              </Link>
            </Button>
            {inv.status === 'ISSUED' && canSell && settings.data && (
              <Button
                onClick={() => {
                  setPayError(null);
                  setPaying({ key: newIdempotencyKey() });
                }}
              >
                <CreditCard aria-hidden />
                Take payment
              </Button>
            )}
            {inv.status === 'PAID' && canRefund && refundable && (
              <Button variant="outline" onClick={() => setRefunding(true)}>
                <Undo2 aria-hidden />
                Refund
              </Button>
            )}
            {inv.status !== 'VOID' && canVoid && inv.creditNotes.length === 0 && (
              <Button variant="outline" onClick={() => setVoiding(true)}>
                <Ban aria-hidden />
                Void
              </Button>
            )}
          </div>
        </div>
      </div>

      {inv.status === 'VOID' && (
        <FormAlert tone="info">
          Voided {inv.voidedAt ? formatDateTime(inv.voidedAt, ctx) : ''} by{' '}
          {inv.voidedBy?.name ?? '—'}: {inv.voidReason}
        </FormAlert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Items</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="divide-y">
              {inv.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium">{item.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {Number(item.quantity)} × {fmt(item.unitPrice)}
                      {item.employeeName && ` · ${item.employeeName}`}
                      {compareMoney(item.discountAmount, item.memberDiscountAmount) > 0 &&
                        ` · discount ${fmt(subtractMoney(item.discountAmount, item.memberDiscountAmount))}`}
                      {compareMoney(item.memberDiscountAmount, '0') > 0 &&
                        ` · member discount ${fmt(item.memberDiscountAmount)}`}
                    </p>
                    {item.packageRedemption && (
                      <p className="text-xs font-medium text-primary">
                        Package session · {item.packageRedemption.packageName}
                      </p>
                    )}
                    {item.soldPackage && (
                      <p className="text-xs text-muted-foreground">Package sold to the client</p>
                    )}
                    {item.soldMembership && (
                      <p className="text-xs text-muted-foreground">Membership sold to the client</p>
                    )}
                    {item.giftVoucher && (
                      <p className="text-xs">
                        Voucher{' '}
                        <span className="font-mono">
                          {formatVoucherCode(item.giftVoucher.code)}
                        </span>
                      </p>
                    )}
                    {compareMoney(item.refundedAmount, '0') > 0 && (
                      <Badge variant="muted">Refunded {fmt(item.refundedAmount)}</Badge>
                    )}
                    {Number(item.restockedQuantity) > 0 && (
                      <Badge variant="muted">{item.restockedQuantity} back in stock</Badge>
                    )}
                  </div>
                  <p className="shrink-0 tabular-nums">{fmt(item.lineTotal)}</p>
                </li>
              ))}
            </ul>
            <InvoiceTotals invoice={inv} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Payments</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {inv.payments.length === 0 ? (
                <p className="text-muted-foreground">No payments yet.</p>
              ) : (
                <ul className="space-y-2">
                  {inv.payments.map((p) => (
                    <li key={p.id} className="flex justify-between gap-2">
                      <span>
                        {p.kind === 'REFUND' ? 'Refund · ' : ''}
                        {p.methodName}
                        {p.giftVoucherCode && (
                          <span className="font-mono"> {formatVoucherCode(p.giftVoucherCode)}</span>
                        )}
                        {p.reference && (
                          <span className="text-muted-foreground"> · {p.reference}</span>
                        )}
                        {p.loyaltyPoints !== null && (
                          <span className="text-muted-foreground"> · {p.loyaltyPoints} points</span>
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {formatDateTime(p.createdAt, ctx)} · {p.receivedBy.name ?? '—'}
                        </span>
                      </span>
                      <span className="tabular-nums">
                        {p.kind === 'REFUND' ? `−${fmt(p.amount)}` : fmt(p.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <dl className="space-y-1 border-t pt-3">
                <div className="flex justify-between">
                  <dt>Paid</dt>
                  <dd className="tabular-nums">{fmt(inv.amountPaid)}</dd>
                </div>
                {compareMoney(inv.amountRefunded, '0') > 0 && (
                  <div className="flex justify-between">
                    <dt>Paid back</dt>
                    <dd className="tabular-nums">−{fmt(inv.amountRefunded)}</dd>
                  </div>
                )}
                {inv.status === 'ISSUED' && (
                  <div className="flex justify-between font-semibold">
                    <dt>Balance due</dt>
                    <dd className="tabular-nums">{fmt(inv.balanceDue)}</dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          {inv.creditNotes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Credit notes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {inv.creditNotes.map((note) => (
                  <div key={note.id} className="space-y-0.5">
                    <p className="flex justify-between font-medium">
                      <span>{note.number}</span>
                      <span className="tabular-nums">−{fmt(note.total)}</span>
                    </p>
                    <p className="text-muted-foreground">
                      {formatDateTime(note.issuedAt, ctx)} · {note.issuedBy.name ?? '—'} ·{' '}
                      {note.reason}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {inv.notes && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Notes</CardTitle>
              </CardHeader>
              <CardContent className="text-sm whitespace-pre-line">{inv.notes}</CardContent>
            </Card>
          )}
        </div>
      </div>

      {paying && settings.data && (
        <PaymentDialog
          title={`Payment for ${inv.number}`}
          due={inv.balanceDue}
          methods={settings.data.paymentMethods}
          points={points}
          deposits={deposits.data ?? null}
          pending={addPayments.isPending}
          error={payError}
          onSubmit={(payments) =>
            addPayments.mutate(
              { id: inv.id, key: paying.key, payments },
              {
                onSuccess: (updated) => {
                  setPaying(null);
                  toast.success(updated.status === 'PAID' ? 'Invoice paid' : 'Payment taken');
                },
                onError: (error) => setPayError(errorMessage(error)),
              },
            )
          }
          onClose={() => setPaying(null)}
        />
      )}
      {voiding && <VoidDialog invoice={inv} onClose={() => setVoiding(false)} />}
      {refunding && settings.data && (
        <RefundDialog
          invoice={inv}
          methods={settings.data.paymentMethods}
          onClose={() => setRefunding(false)}
        />
      )}
    </div>
  );
}

export function InvoiceTotals({ invoice }: { invoice: Invoice }) {
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const rows: [string, string][] = [['Subtotal', invoice.subtotal]];
  for (const [label, amount] of discountRows(invoice)) rows.push([label, `-${amount}`]);
  if (invoice.pricesIncludeTax || compareMoney(invoice.discountTotal, '0') > 0) {
    rows.push(['Net', invoice.netTotal]);
  }
  if (compareMoney(invoice.serviceChargeTotal, '0') > 0) {
    rows.push([
      `Service charge (${Number(invoice.serviceChargeRate ?? 0)}%)`,
      invoice.serviceChargeTotal,
    ]);
  }
  for (const tax of invoice.taxSummary)
    rows.push([`${tax.name} (${Number(tax.rate)}%)`, tax.amount]);

  return (
    <dl className="space-y-1 border-t pt-3 text-sm">
      {rows.map(([label, amount]) => (
        <div key={label} className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">
            {amount.startsWith('-') ? `−${fmt(amount.slice(1))}` : fmt(amount)}
          </dd>
        </div>
      ))}
      <div className="flex justify-between gap-2 text-base font-semibold">
        <dt>Total</dt>
        <dd className="tabular-nums">{fmt(invoice.total)}</dd>
      </div>
      {invoice.tips.length > 0 && (
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">
            Tips ({invoice.tips.map((t) => t.employeeName).join(', ')})
          </dt>
          <dd className="tabular-nums">{fmt(invoice.tipTotal)}</dd>
        </div>
      )}
      {invoice.pricesIncludeTax && (
        <p className="text-xs text-muted-foreground">Prices include tax.</p>
      )}
      {invoice.loyaltyPointsEarned !== 0 && (
        <p className="text-xs text-muted-foreground">
          Loyalty points earned: {invoice.loyaltyPointsEarned}
        </p>
      )}
    </dl>
  );
}

function VoidDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const ctx = useFormatContext();
  const voidInvoice = useVoidInvoice();
  const [key] = useState(newIdempotencyKey);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const valid = reason.trim().length >= 3;
  const paidBack = subtractMoney(invoice.amountPaid, invoice.amountRefunded);

  return (
    <Dialog open onOpenChange={(open) => !open && !voidInvoice.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void {invoice.number}?</DialogTitle>
          <DialogDescription>
            The invoice stays on record as void and its number is not reused.
            {compareMoney(paidBack, '0') > 0 &&
              ` Its payments (${formatMoney(paidBack, ctx)}) are reversed: give the money back the way it was paid.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            voidInvoice.mutate(
              { id: invoice.id, key, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success(`${invoice.number} voided`);
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <FormField id="void-reason" label="Reason" hint="Kept in the audit log.">
            <Textarea
              autoFocus
              maxLength={255}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Keep invoice
            </Button>
            <Button type="submit" variant="destructive" disabled={!valid || voidInvoice.isPending}>
              {voidInvoice.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Void invoice
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RefundDialog({
  invoice,
  methods,
  onClose,
}: {
  invoice: Invoice;
  methods: readonly PaymentMethod[];
  onClose: () => void;
}) {
  const ctx = useFormatContext();
  const refund = useRefundInvoice();
  const [key] = useState(newIdempotencyKey);
  const lines = invoice.items.filter(
    (i) => i.type !== 'GIFT_VOUCHER' && compareMoney(i.lineTotal, i.refundedAmount) > 0,
  );
  // Vouchers and points are not paid back in kind: refund with money.
  const outMethods = methods.filter(
    (m) => m.type !== 'GIFT_VOUCHER' && m.type !== 'LOYALTY_POINTS' && m.type !== 'ONLINE_DEPOSIT',
  );
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  /** Product lines: units back on the shelf (empty: none come back). */
  const [restock, setRestock] = useState<Record<string, string>>({});
  const [methodId, setMethodId] = useState(
    outMethods.find((m) => m.type === invoice.payments[0]?.methodType)?.id ?? outMethods[0]?.id,
  );
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);

  const chosen = lines
    .map((l) => ({ line: l, amount: amounts[l.id] ?? '' }))
    .filter((x) => x.amount !== '');
  const problems = chosen.filter(
    (x) =>
      !isMoney(x.amount) ||
      compareMoney(x.amount, '0') <= 0 ||
      compareMoney(x.amount, subtractMoney(x.line.lineTotal, x.line.refundedAmount)) > 0,
  );
  const total = sumMoney(chosen.filter((x) => isMoney(x.amount)).map((x) => x.amount));
  const restockable = (line: Invoice['items'][number]) =>
    Number(line.quantity) - Number(line.restockedQuantity);
  const restockProblems = chosen.filter((x) => {
    const units = restock[x.line.id]?.trim();
    if (!units || x.line.type !== 'PRODUCT') return false;
    return !isPositiveQuantity(units) || Number(units) > restockable(x.line);
  });
  const valid =
    chosen.length > 0 &&
    problems.length === 0 &&
    restockProblems.length === 0 &&
    reason.trim().length >= 3 &&
    Boolean(methodId);

  return (
    <Dialog open onOpenChange={(open) => !open && !refund.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Refund {invoice.number}</DialogTitle>
          <DialogDescription>
            A credit note records what is refunded, with its share of service charge and tax. The
            money is paid back now.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !methodId) return;
            refund.mutate(
              {
                id: invoice.id,
                key,
                reason: reason.trim(),
                items: chosen.map((x) => {
                  const units = x.line.type === 'PRODUCT' ? restock[x.line.id]?.trim() : '';
                  return {
                    invoiceItemId: x.line.id,
                    amount: x.amount,
                    ...(units ? { restockQuantity: units } : {}),
                  };
                }),
                payments: [{ methodId, amount: total, reference: reference.trim() || null }],
              },
              {
                onSuccess: () => {
                  toast.success('Refund recorded');
                  onClose();
                },
                onError: (error) => setFailure(errorMessage(error)),
              },
            );
          }}
        >
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">What is refunded</legend>
            {lines.map((line) => {
              const left = subtractMoney(line.lineTotal, line.refundedAmount);
              return (
                <div key={line.id} className="grid grid-cols-[1fr_7rem_auto] items-center gap-2">
                  <label htmlFor={`refund-${line.id}`} className="min-w-0 text-sm">
                    <span className="block truncate">{line.description}</span>
                    <span className="text-xs text-muted-foreground">
                      up to {formatMoney(left, ctx)}
                    </span>
                  </label>
                  <Input
                    id={`refund-${line.id}`}
                    inputMode="decimal"
                    value={amounts[line.id] ?? ''}
                    onChange={(e) =>
                      setAmounts((a) => ({ ...a, [line.id]: e.target.value.trim() }))
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setAmounts((a) => ({ ...a, [line.id]: left }))}
                  >
                    All
                  </Button>
                  {line.type === 'PRODUCT' && amounts[line.id] && restockable(line) > 0 && (
                    <div className="col-span-3 flex items-center gap-2 pl-2 text-sm">
                      <label htmlFor={`restock-${line.id}`} className="text-muted-foreground">
                        Units back in stock (of {restockable(line)})
                      </label>
                      <Input
                        id={`restock-${line.id}`}
                        inputMode="decimal"
                        className="w-20"
                        placeholder="0"
                        value={restock[line.id] ?? ''}
                        onChange={(e) =>
                          setRestock((r) => ({ ...r, [line.id]: e.target.value.trim() }))
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {problems.length > 0 && (
              <p className="text-sm text-destructive">
                Refund a positive amount, at most what is left on each line.
              </p>
            )}
            {restockProblems.length > 0 && (
              <p className="text-sm text-destructive">
                Put back at most the units sold and not yet returned.
              </p>
            )}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="refund-method" label="Paid back by">
              <NativeSelect value={methodId} onChange={(e) => setMethodId(e.target.value)}>
                {outMethods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="refund-reference" label="Reference (optional)">
              <Input
                maxLength={100}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </FormField>
          </div>
          <FormField id="refund-reason" label="Reason" hint="Printed on the credit note.">
            <Textarea maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || refund.isPending}>
              {refund.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Refund {formatMoney(total, ctx)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
