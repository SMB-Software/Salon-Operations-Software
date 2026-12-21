import { cn } from '@/lib/utils';

export interface BarListItem {
  key: string;
  label: string;
  /** Secondary text under the label (a count, a share). */
  detail?: string;
  value: number;
  /** The value as shown at the bar's end. */
  display: string;
}

/**
 * Ranked horizontal bars for one measure (top services, expense categories,
 * payment methods): the label and the value in text tokens, the bar in the
 * brand hue, scaled to the largest value. Each row reads as text, so it needs
 * no separate table view.
 */
export function BarList({
  items,
  className,
  empty = 'Nothing to show for this period.',
}: {
  items: readonly BarListItem[];
  className?: string;
  empty?: string;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const max = Math.max(...items.map((i) => Math.abs(i.value)), 0) || 1;
  return (
    <ul className={cn('space-y-3', className)}>
      {items.map((item) => (
        <li key={item.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {item.label}
              {item.detail && (
                <span className="ml-2 text-xs text-muted-foreground">{item.detail}</span>
              )}
            </span>
            <span className="shrink-0 font-medium tabular-nums">{item.display}</span>
          </div>
          <div className="h-2 w-full rounded-full bg-muted" aria-hidden>
            <div
              className="h-2 rounded-full bg-chart-1"
              style={{
                width: `${Math.max((Math.abs(item.value) / max) * 100, item.value ? 1 : 0)}%`,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
