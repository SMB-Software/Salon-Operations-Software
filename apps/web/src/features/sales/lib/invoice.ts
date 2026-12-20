import { compareMoney, type Invoice, subtractMoney, sumMoney } from '@salon/shared';

/**
 * The discount lines of an invoice: the member discount (from the client's
 * membership) apart from discounts given at the till. Amounts are positive.
 */
export function discountRows(
  invoice: Pick<Invoice, 'items' | 'discountTotal' | 'discountReason' | 'membership'>,
): [string, string][] {
  const member = sumMoney(invoice.items.map((i) => i.memberDiscountAmount));
  const other = subtractMoney(invoice.discountTotal, member);
  const rows: [string, string][] = [];
  if (compareMoney(member, '0') > 0) {
    const plan = invoice.membership;
    rows.push([
      plan ? `${plan.planName} discount (${Number(plan.discountRate)}%)` : 'Member discount',
      member,
    ]);
  }
  if (compareMoney(other, '0') > 0) {
    rows.push([
      invoice.discountReason ? `Discount (${invoice.discountReason})` : 'Discount',
      other,
    ]);
  }
  return rows;
}
