import type { AdvanceStatus, PayrollStatus } from '@salon/shared';
import { Badge } from '@/components/ui/badge';

const RUN: Record<PayrollStatus, { tone: 'info' | 'success' | 'warning'; label: string }> = {
  DRAFT: { tone: 'warning', label: 'Draft' },
  APPROVED: { tone: 'info', label: 'Approved' },
  LOCKED: { tone: 'success', label: 'Locked' },
};

export function PayrollStatusBadge({ status }: { status: PayrollStatus }) {
  const { tone, label } = RUN[status];
  return <Badge variant={tone}>{label}</Badge>;
}

const ADVANCE: Record<AdvanceStatus, { tone: 'info' | 'success' | 'muted'; label: string }> = {
  OPEN: { tone: 'info', label: 'Recovering' },
  SETTLED: { tone: 'success', label: 'Recovered' },
  CANCELLED: { tone: 'muted', label: 'Cancelled' },
};

export function AdvanceStatusBadge({ status }: { status: AdvanceStatus }) {
  const { tone, label } = ADVANCE[status];
  return <Badge variant={tone}>{label}</Badge>;
}
