import { Badge } from '@/components/ui/badge';

const tones = {
  ACTIVE: { variant: 'success', label: 'Active' },
  INACTIVE: { variant: 'muted', label: 'Inactive' },
  INVITED: { variant: 'info', label: 'Invited' },
  SUSPENDED: { variant: 'warning', label: 'Suspended' },
  CLOSED: { variant: 'muted', label: 'Closed' },
} as const;

export type Status = keyof typeof tones;

export function StatusBadge({ status }: { status: Status }) {
  const { variant, label } = tones[status];
  return <Badge variant={variant}>{label}</Badge>;
}
