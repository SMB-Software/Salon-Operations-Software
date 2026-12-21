'use client';

import type { ReportInterval } from '@salon/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime, formatMoney, type FormatContext } from '@/lib/format';

/** "21 Dec" for a day, "Dec 2026" for a month (labels for charts and tables). */
export function periodLabel(
  period: string,
  interval: ReportInterval,
  ctx: Pick<FormatContext, 'locale'>,
  long = false,
): string {
  const at = new Date(`${interval === 'day' ? period : `${period}-01`}T12:00:00Z`);
  const options: Intl.DateTimeFormatOptions =
    interval === 'day'
      ? long
        ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
        : { day: 'numeric', month: 'short' }
      : { month: long ? 'long' : 'short', year: 'numeric' };
  return formatDateTime(at, { locale: ctx.locale, timeZone: 'UTC' }, options);
}

/** Money for tables; whole units for headline tiles. */
export const money = (ctx: FormatContext) => (amount: string) => formatMoney(amount, ctx);
export const headline = (ctx: FormatContext) => (amount: string) =>
  formatMoney(amount, ctx, { wholeUnits: true });

/** A card with a title and an optional line under it; content flush for tables. */
export function Panel({
  title,
  description,
  flush,
  className,
  children,
}: {
  title: string;
  description?: string;
  /** Tables run edge to edge. */
  flush?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={flush ? `py-0 ${className ?? ''}` : className}>
      <CardHeader className={flush ? 'pt-6' : undefined}>
        <CardTitle className="text-lg">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className={flush ? 'px-0' : undefined}>{children}</CardContent>
    </Card>
  );
}
