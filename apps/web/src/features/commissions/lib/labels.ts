import type { CommissionKind, CommissionRule } from '@salon/shared';

export const KIND_LABEL: Record<CommissionKind, string> = {
  COMMISSION: 'Commission',
  TIP: 'Tip',
  ADJUSTMENT: 'Adjustment',
};

/** "Hair (category) · Nimal" — what a rule applies to. */
export function ruleTarget(rule: CommissionRule): string {
  const what =
    rule.itemType === 'CUSTOM'
      ? 'Custom items'
      : rule.itemType === 'PRODUCT'
        ? 'Products'
        : rule.service
          ? rule.service.name
          : rule.category
            ? `${rule.category.name} (category)`
            : 'All services';
  return rule.employee ? `${what} · ${rule.employee.fullName}` : what;
}

/** "10%", "LKR 500 each" or "10% → 12% from 100,000". */
export function ruleRate(
  rule: Pick<CommissionRule, 'calcType' | 'rate' | 'fixedAmount' | 'tiers'>,
  money: (amount: string) => string,
): string {
  if (rule.calcType === 'FIXED') return `${money(rule.fixedAmount ?? '0')} each`;
  const base = `${Number(rule.rate ?? 0)}%`;
  if (!rule.tiers.length) return base;
  return [base, ...rule.tiers.map((t) => `${Number(t.rate)}% from ${money(t.fromAmount)}`)].join(
    ' → ',
  );
}
