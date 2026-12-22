'use client';

import {
  type BookingDeposit,
  compareMoney,
  formatBookingReference,
  isMoney,
  maxPointsPayment,
  type PaymentMethod,
  pointsForAmount,
  subtractMoney,
  sumMoney,
} from '@salon/shared';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { FormAlert } from '@/components/shared/form-alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { formatMoney } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import type { PaymentInput } from '../api/use-sales';
import type { PointsContext } from './pos-benefits';

interface Row {
  key: number;
  methodId: string;
  amount: string;
  tendered: string;
  reference: string;
  voucherCode: string;
  depositId: string;
}

const ZERO = '0.00';
const money = (value: string) => (isMoney(value) ? value : ZERO);

/**
 * Takes one or more payments (split tender). Paying less than is due leaves
 * a balance on the invoice; cash shows the change to give back. Loyalty
 * points are offered only with the client's points (`points`).
 */
export function PaymentDialog({
  title,
  due,
  methods: allMethods,
  points = null,
  deposits = null,
  pending,
  error,
  allowPartial = true,
  onSubmit,
  onClose,
}: {
  title: string;
  /** Amount to collect (total incl. tips, minus anything already paid). */
  due: string;
  methods: readonly PaymentMethod[];
  /** The client's points; without it the points method is not offered. */
  points?: PointsContext | null;
  /** The client's paid online deposits with something left; without any the method is not offered. */
  deposits?: readonly BookingDeposit[] | null;
  pending: boolean;
  error: string | null;
  allowPartial?: boolean;
  onSubmit: (payments: PaymentInput[]) => void;
  onClose: () => void;
}) {
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const methods = allMethods.filter(
    (m) =>
      (m.type !== 'LOYALTY_POINTS' || points) &&
      (m.type !== 'ONLINE_DEPOSIT' || (deposits && deposits.length > 0)),
  );
  const depositOf = (row: Row) => deposits?.find((d) => d.id === row.depositId);
  const preferred = methods.find((m) => m.type === 'CASH') ?? methods[0];
  // Nothing to collect (a zero total): no payment rows, the sale just completes.
  const [rows, setRows] = useState<Row[]>(
    compareMoney(due, ZERO) > 0
      ? [
          {
            key: 0,
            methodId: preferred?.id ?? '',
            amount: due,
            tendered: '',
            reference: '',
            voucherCode: '',
            depositId: '',
          },
        ]
      : [],
  );
  const methodOf = (row: Row) => methods.find((m) => m.id === row.methodId);

  const paying = sumMoney(rows.map((r) => money(r.amount)));
  const pointsOf = (row: Row) =>
    points && isMoney(row.amount) ? pointsForAmount(row.amount, points.pointValue) : null;
  const pointsUsed = rows
    .filter((r) => methodOf(r)?.type === 'LOYALTY_POINTS')
    .reduce((sum, r) => sum + (pointsOf(r) ?? 0), 0);
  const remaining = subtractMoney(due, paying);
  const over = compareMoney(paying, due) > 0;
  const rowProblems = rows.map((row) => {
    const method = methodOf(row);
    if (!method) return 'Choose how they pay';
    if (!isMoney(row.amount) || compareMoney(row.amount, ZERO) <= 0) return 'Enter an amount';
    if (method.type === 'GIFT_VOUCHER' && row.voucherCode.replace(/[\s-]/g, '').length !== 12) {
      return 'Enter the 12-character voucher code';
    }
    if (method.type === 'LOYALTY_POINTS' && points) {
      if (pointsOf(row) === null) return `Points pay in steps of ${fmt(points.pointValue)}`;
      if (points.balance < points.minRedeemPoints) {
        return `Points can be used from ${points.minRedeemPoints}; the client has ${points.balance}`;
      }
      if (pointsUsed > points.balance) return `The client has ${points.balance} points`;
    }
    if (method.type === 'ONLINE_DEPOSIT') {
      const deposit = depositOf(row);
      if (!deposit) return 'Choose the deposit';
      const fromIt = sumMoney(
        rows.filter((r) => r.depositId === deposit.id).map((r) => money(r.amount)),
      );
      if (compareMoney(fromIt, deposit.remaining) > 0) {
        return `Only ${fmt(deposit.remaining)} is left of this deposit`;
      }
    }
    if (method.type === 'CASH' && row.tendered) {
      if (!isMoney(row.tendered)) return 'Enter the cash handed over';
      if (compareMoney(row.tendered, row.amount) < 0) return 'Less cash than the amount';
    }
    return null;
  });
  const partial = compareMoney(remaining, ZERO) > 0;
  const blocked =
    over ||
    rowProblems.some(Boolean) ||
    (!allowPartial && partial) ||
    (compareMoney(due, ZERO) > 0 && compareMoney(paying, ZERO) === 0);

  const update = (key: number, patch: Partial<Row>) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const addRow = () =>
    setRows((current) => [
      ...current,
      {
        key: Math.max(-1, ...current.map((r) => r.key)) + 1,
        methodId: methods.find((m) => m.type === 'CARD')?.id ?? preferred?.id ?? '',
        amount: compareMoney(remaining, ZERO) > 0 ? remaining : '',
        tendered: '',
        reference: '',
        voucherCode: '',
        depositId: '',
      },
    ]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked || pending) return;
    onSubmit(
      rows.map((row) => {
        const method = methodOf(row)!;
        return {
          methodId: row.methodId,
          amount: row.amount,
          ...(method.type === 'CASH' && row.tendered ? { tenderedAmount: row.tendered } : {}),
          ...(!['CASH', 'GIFT_VOUCHER', 'LOYALTY_POINTS', 'ONLINE_DEPOSIT'].includes(method.type) &&
          row.reference.trim()
            ? { reference: row.reference.trim() }
            : {}),
          ...(method.type === 'GIFT_VOUCHER'
            ? { giftVoucherCode: row.voucherCode.replace(/[\s-]/g, '').toUpperCase() }
            : {}),
          ...(method.type === 'ONLINE_DEPOSIT' ? { bookingDepositId: row.depositId } : {}),
        };
      }),
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            To collect: <span className="font-semibold text-foreground">{fmt(due)}</span>
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {rows.map((row, index) => {
            const method = methodOf(row);
            const change =
              method?.type === 'CASH' &&
              isMoney(row.tendered) &&
              isMoney(row.amount) &&
              compareMoney(row.tendered, row.amount) >= 0
                ? subtractMoney(row.tendered, row.amount)
                : null;
            const id = `pay-${row.key}`;
            return (
              <fieldset key={row.key} className="space-y-3 rounded-lg border p-3">
                <legend className="sr-only">Payment {index + 1}</legend>
                <div className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`${id}-method`}>Method</Label>
                    <NativeSelect
                      id={`${id}-method`}
                      value={row.methodId}
                      onChange={(e) => {
                        const next = methods.find((m) => m.id === e.target.value);
                        const first = next?.type === 'ONLINE_DEPOSIT' ? deposits?.[0] : undefined;
                        update(row.key, {
                          methodId: e.target.value,
                          ...(first
                            ? {
                                depositId: first.id,
                                amount:
                                  isMoney(row.amount) &&
                                  compareMoney(row.amount, first.remaining) > 0
                                    ? first.remaining
                                    : row.amount,
                              }
                            : {}),
                        });
                      }}
                    >
                      {methods.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${id}-amount`}>Amount</Label>
                    <Input
                      id={`${id}-amount`}
                      inputMode="decimal"
                      value={row.amount}
                      onChange={(e) => update(row.key, { amount: e.target.value.trim() })}
                      className="tabular-nums"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove payment ${index + 1}`}
                    disabled={rows.length === 1}
                    onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {method?.type === 'CASH' && (
                  <div className="grid grid-cols-2 items-end gap-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`${id}-tendered`}>Cash handed over (optional)</Label>
                      <Input
                        id={`${id}-tendered`}
                        inputMode="decimal"
                        value={row.tendered}
                        onChange={(e) => update(row.key, { tendered: e.target.value.trim() })}
                        className="tabular-nums"
                      />
                    </div>
                    <p className="pb-2 text-sm" aria-live="polite">
                      {change !== null && (
                        <>
                          Change: <span className="font-semibold tabular-nums">{fmt(change)}</span>
                        </>
                      )}
                    </p>
                  </div>
                )}
                {method?.type === 'GIFT_VOUCHER' && (
                  <div className="space-y-1.5">
                    <Label htmlFor={`${id}-voucher`}>Voucher code</Label>
                    <Input
                      id={`${id}-voucher`}
                      autoCapitalize="characters"
                      autoComplete="off"
                      placeholder="ABCD EFGH JKMN"
                      value={row.voucherCode}
                      onChange={(e) => update(row.key, { voucherCode: e.target.value })}
                    />
                  </div>
                )}
                {method?.type === 'LOYALTY_POINTS' && points && (
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">
                      {pointsOf(row) !== null && `${pointsOf(row)} points · `}
                      client has {points.balance}
                    </span>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="px-0"
                      onClick={() => {
                        const others = subtractMoney(paying, money(row.amount));
                        const left = subtractMoney(due, others);
                        const otherPoints = pointsUsed - (pointsOf(row) ?? 0);
                        update(row.key, {
                          amount: maxPointsPayment(
                            points.balance - otherPoints,
                            points.pointValue,
                            compareMoney(left, ZERO) > 0 ? left : ZERO,
                          ).amount,
                        });
                      }}
                    >
                      Use the most
                    </Button>
                  </div>
                )}
                {method?.type === 'ONLINE_DEPOSIT' && deposits && (
                  <div className="space-y-1.5">
                    <Label htmlFor={`${id}-deposit`}>Deposit</Label>
                    <NativeSelect
                      id={`${id}-deposit`}
                      value={row.depositId}
                      onChange={(e) => update(row.key, { depositId: e.target.value })}
                    >
                      {deposits.map((d) => (
                        <option key={d.id} value={d.id}>
                          {formatBookingReference(d.reference)} · {fmt(d.remaining)} left
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                )}
                {method &&
                  !['CASH', 'GIFT_VOUCHER', 'LOYALTY_POINTS', 'ONLINE_DEPOSIT'].includes(
                    method.type,
                  ) && (
                    <div className="space-y-1.5">
                      <Label htmlFor={`${id}-reference`}>Reference (optional)</Label>
                      <Input
                        id={`${id}-reference`}
                        maxLength={100}
                        placeholder="Approval code or transfer reference"
                        value={row.reference}
                        onChange={(e) => update(row.key, { reference: e.target.value })}
                      />
                    </div>
                  )}
                {rowProblems[index] && row.amount !== '' && (
                  <p className="text-sm text-destructive">{rowProblems[index]}</p>
                )}
              </fieldset>
            );
          })}

          <Button type="button" variant="outline" size="sm" onClick={addRow}>
            <Plus aria-hidden />
            Split payment
          </Button>

          <dl className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm" aria-live="polite">
            <div className="flex justify-between">
              <dt>Paying now</dt>
              <dd className="font-medium tabular-nums">{fmt(paying)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{over ? 'More than is due by' : 'Left to pay'}</dt>
              <dd className={over ? 'font-medium text-destructive tabular-nums' : 'tabular-nums'}>
                {fmt(over ? subtractMoney(paying, due) : remaining)}
              </dd>
            </div>
          </dl>
          {partial && allowPartial && !over && compareMoney(paying, ZERO) > 0 && (
            <FormAlert tone="info">
              The rest stays on the invoice as a balance to settle later.
            </FormAlert>
          )}
          {error && <FormAlert>{error}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Back
            </Button>
            <Button type="submit" disabled={blocked || pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {compareMoney(due, ZERO) === 0 ? 'Complete sale' : `Take ${fmt(paying)}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
