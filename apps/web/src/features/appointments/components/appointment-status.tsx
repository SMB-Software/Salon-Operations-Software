'use client';

import type { AppointmentStatus } from '@salon/shared';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const BADGE: Record<
  AppointmentStatus,
  'info' | 'default' | 'warning' | 'success' | 'muted' | 'destructive' | 'secondary'
> = {
  BOOKED: 'info',
  CONFIRMED: 'secondary',
  CHECKED_IN: 'warning',
  IN_SERVICE: 'default',
  COMPLETED: 'success',
  CANCELLED: 'muted',
  NO_SHOW: 'destructive',
};

/** Calendar block colours by status (semantic tokens only, docs/12). */
export const BLOCK_CLASS: Record<AppointmentStatus, string> = {
  BOOKED: 'border-info/50 bg-info/12 text-foreground',
  CONFIRMED: 'border-primary/40 bg-primary/10 text-foreground',
  CHECKED_IN: 'border-warning/60 bg-warning/20 text-foreground',
  IN_SERVICE: 'border-primary bg-primary text-primary-foreground',
  COMPLETED: 'border-success/50 bg-success/12 text-foreground',
  CANCELLED:
    'border-dashed border-muted-foreground/40 bg-muted/60 text-muted-foreground line-through',
  NO_SHOW: 'border-dashed border-destructive/50 bg-destructive/10 text-muted-foreground',
};

export function AppointmentStatusBadge({
  status,
  className,
}: {
  status: AppointmentStatus;
  className?: string;
}) {
  const t = useTranslations('appointments.status');
  return (
    <Badge variant={BADGE[status]} className={cn(className)}>
      {t(status)}
    </Badge>
  );
}
