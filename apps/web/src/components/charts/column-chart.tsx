'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { compactNumber, niceTicks } from './scale';

export interface ColumnPoint {
  /** Axis label (a date or month). */
  label: string;
  /** Long label for the tooltip, e.g. "Mon 21 Dec". */
  title?: string;
  value: number;
  /** The value as shown in the tooltip (formatted money). */
  display: string;
}

/**
 * One series over time as columns (sales by day or month). Plain HTML so it
 * follows the theme tokens: the brand hue for the marks, text tokens for
 * every label, hairline gridlines. Hover or focus a column for its value;
 * the page's table is the full accessible view of the same numbers.
 */
export function ColumnChart({
  points,
  locale,
  label,
  height = 200,
  className,
}: {
  points: readonly ColumnPoint[];
  locale: string;
  /** What the chart shows, for screen readers. */
  label: string;
  height?: number;
  className?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const values = points.map((p) => p.value);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const top = ticks.at(-1) ?? 0;
  const bottom = ticks[0] ?? 0;
  const span = top - bottom || 1;
  const pct = (v: number) => ((v - bottom) / span) * 100;
  const zero = pct(0);
  // Label every nth column so axis labels never collide.
  const every = Math.max(1, Math.ceil(points.length / 8));
  const shown = active === null ? null : points[active];

  return (
    <figure className={cn('w-full', className)} aria-label={label}>
      <div className="flex gap-2">
        <div
          className="relative w-12 shrink-0 text-right text-xs text-muted-foreground"
          style={{ height }}
        >
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute right-0 tabular-nums"
              style={{ bottom: `${pct(t)}%`, transform: 'translateY(50%)' }}
            >
              {compactNumber(t, locale)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height }}>
          {ticks.map((t) => (
            <div
              key={t}
              aria-hidden
              className={cn(
                'absolute inset-x-0 h-px',
                t === 0 ? 'bg-muted-foreground/40' : 'bg-border',
              )}
              style={{ bottom: `${pct(t)}%` }}
            />
          ))}
          <ul className="absolute inset-0 flex items-stretch gap-0.5" role="list">
            {points.map((p, i) => {
              const negative = p.value < 0;
              const size = Math.abs(pct(p.value) - zero);
              return (
                <li key={p.label} className="relative flex flex-1 justify-center">
                  <button
                    type="button"
                    className="absolute inset-0 cursor-default rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`${p.title ?? p.label}: ${p.display}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                  />
                  <span
                    aria-hidden
                    className={cn(
                      'pointer-events-none absolute w-full max-w-6 bg-chart-1 transition-opacity',
                      negative ? 'rounded-b-[4px]' : 'rounded-t-[4px]',
                      active !== null && active !== i && 'opacity-60',
                    )}
                    style={
                      negative
                        ? { top: `${100 - zero}%`, height: `${size}%` }
                        : { bottom: `${zero}%`, height: `${size}%`, minHeight: p.value > 0 ? 1 : 0 }
                    }
                  />
                </li>
              );
            })}
          </ul>
          {shown && active !== null && (
            <div
              role="status"
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-md"
              style={{ left: `${((active + 0.5) / points.length) * 100}%` }}
            >
              <p className="text-muted-foreground">{shown.title ?? shown.label}</p>
              <p className="font-semibold tabular-nums">{shown.display}</p>
            </div>
          )}
        </div>
      </div>
      <div className="mt-1.5 flex gap-0.5 pl-14 text-xs text-muted-foreground" aria-hidden>
        {points.map((p, i) => (
          <span key={p.label} className="flex-1 truncate text-center">
            {i % every === 0 ? p.label : ''}
          </span>
        ))}
      </div>
    </figure>
  );
}
