import type {
  CustomerMembership,
  CustomerPackage,
  CustomerPackageStatus,
  LoyaltyTransactionType,
} from '@salon/shared';
import { Badge } from '@/components/ui/badge';

type Tone = 'info' | 'success' | 'muted' | 'warning' | 'destructive' | 'secondary';

export const HOLDING_STATUS_LABEL: Record<CustomerPackageStatus, string> = {
  PENDING: 'Awaiting payment',
  ACTIVE: 'Active',
  CANCELLED: 'Cancelled',
  VOID: 'Void',
};

/** A client's package: active ones read "Expired" or "Used up" when they can no longer be used. */
export function PackageStatusBadge({ held }: { held: CustomerPackage }) {
  const [tone, label]: [Tone, string] =
    held.status !== 'ACTIVE'
      ? [held.status === 'PENDING' ? 'info' : 'muted', HOLDING_STATUS_LABEL[held.status]]
      : held.expired
        ? ['warning', 'Expired']
        : held.items.every((i) => i.remaining === 0)
          ? ['muted', 'Used up']
          : ['success', 'Active'];
  return <Badge variant={tone}>{label}</Badge>;
}

/**
 * A client's membership. An active one that does not cover today has either
 * ended or (a renewal bought early) not started yet.
 */
export function MembershipStatusBadge({
  membership,
  today,
}: {
  membership: CustomerMembership;
  today: string;
}) {
  const [tone, label]: [Tone, string] =
    membership.status !== 'ACTIVE'
      ? [
          membership.status === 'PENDING' ? 'info' : 'muted',
          HOLDING_STATUS_LABEL[membership.status],
        ]
      : membership.current
        ? ['success', 'Current']
        : membership.startsOn > today
          ? ['info', 'Starts later']
          : ['muted', 'Ended'];
  return <Badge variant={tone}>{label}</Badge>;
}

export const POINTS_TYPE_LABEL: Record<LoyaltyTransactionType, string> = {
  EARN: 'Earned',
  REDEEM: 'Spent',
  REVERSAL: 'Reversed',
  ADJUST: 'Adjustment',
  MERGE: 'Merged profile',
};

/** "10%" from a stored rate such as "10.0000". */
export const percent = (rate: string): string => `${Number(rate)}%`;

/** "5 sessions" / "1 session". */
export const sessions = (n: number): string => `${n} session${n === 1 ? '' : 's'}`;
