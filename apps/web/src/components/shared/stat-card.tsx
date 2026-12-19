import type { LucideIcon } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  label: string;
  /** Formatted value. Pass null while there is no data source yet. */
  value: string | null;
  icon: LucideIcon;
  /** Secondary line: trend, comparison, or why there is no value. */
  hint?: string;
  className?: string;
}

/** KPI tile used on dashboards. */
export function StatCard({ label, value, icon: Icon, hint, className }: StatCardProps) {
  return (
    <Card className={cn('gap-3 py-5', className)}>
      <CardContent className="flex items-start justify-between gap-4 px-5">
        <div className="min-w-0 space-y-1.5">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <p
            className={cn(
              'font-display text-3xl font-semibold tracking-tight tabular-nums',
              value === null && 'text-muted-foreground/50',
            )}
          >
            {value ?? '—'}
          </p>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Icon className="size-5" aria-hidden />
        </span>
      </CardContent>
    </Card>
  );
}
