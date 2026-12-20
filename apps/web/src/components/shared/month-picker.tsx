'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** "2026-12" shifted by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** "December 2026" in the user's locale. */
export function monthLabel(month: string, locale: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, m - 1, 1)));
}

/** A month ("YYYY-MM") with previous / next buttons. */
export function MonthPicker({
  value,
  onChange,
  max,
  label = 'Month',
}: {
  value: string;
  onChange: (month: string) => void;
  /** Latest selectable month. */
  max?: string;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        aria-label="Previous month"
        onClick={() => onChange(shiftMonth(value, -1))}
      >
        <ChevronLeft />
      </Button>
      <Input
        type="month"
        aria-label={label}
        className="w-40"
        value={value}
        max={max}
        onChange={(e) => e.target.value && onChange(e.target.value)}
      />
      <Button
        variant="outline"
        size="icon"
        aria-label="Next month"
        disabled={max !== undefined && value >= max}
        onClick={() => onChange(shiftMonth(value, 1))}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}
