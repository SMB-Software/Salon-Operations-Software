'use client';

import {
  addDays,
  type ExportFormat,
  localDate,
  MAX_PERIOD_REPORT_DAYS,
  monthRange,
  type PermissionKey,
} from '@salon/shared';
import {
  BarChart3,
  CalendarDays,
  Download,
  Gift,
  Landmark,
  Loader2,
  Package,
  Receipt,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { cn } from '@/lib/utils';
import { usePermission, useSessionPermissions, useSessionStore } from '@/stores/session-store';
import { type ReportName, useExportReport } from '../api/use-reports';

const sections: {
  href: string;
  title: string;
  icon: typeof BarChart3;
  /** Any of these opens the report (the API enforces access). */
  permissions: readonly PermissionKey[];
}[] = [
  { href: '/reports/sales', title: 'Sales', icon: BarChart3, permissions: ['reports.view'] },
  {
    href: '/reports/daily-sales',
    title: 'Daily sales',
    icon: CalendarDays,
    permissions: ['reports.view'],
  },
  {
    href: '/reports/profit-and-loss',
    title: 'Profit & loss',
    icon: Landmark,
    permissions: ['reports.financial.view'],
  },
  {
    href: '/reports/staff-costs',
    title: 'Staff costs',
    icon: Users,
    permissions: ['reports.financial.view'],
  },
  {
    href: '/reports/expenses',
    title: 'Expenses',
    icon: Receipt,
    permissions: ['reports.financial.view'],
  },
  {
    href: '/reports/stock-valuation',
    title: 'Stock value',
    icon: Package,
    permissions: ['reports.financial.view', 'inventory.view'],
  },
  {
    href: '/reports/client-benefits',
    title: 'Client benefits',
    icon: Gift,
    permissions: ['reports.view'],
  },
];

/** Everything that opens some report (for the sidebar). */
export const REPORT_PERMISSIONS: readonly PermissionKey[] = [
  ...new Set(sections.flatMap((s) => s.permissions)),
];

const allowed = (permissions: ReadonlySet<string> | null, keys: readonly PermissionKey[]) =>
  Boolean(permissions && keys.some((k) => permissions.has(k)));

/** Report sections the user may open. */
export function ReportsNav() {
  const pathname = usePathname();
  const permissions = useSessionPermissions();
  const visible = sections.filter((s) => allowed(permissions, s.permissions));
  if (visible.length < 2) return null;
  return (
    <nav aria-label="Reports" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {visible.map(({ href, title, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors',
              active
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden />
            {title}
          </Link>
        );
      })}
    </nav>
  );
}

/** /reports: opens the first report this role may see. */
export function ReportsHome() {
  const permissions = useSessionPermissions();
  const first = sections.find((s) => allowed(permissions, s.permissions))?.href ?? null;
  const router = useRouter();
  useEffect(() => {
    if (first) router.replace(first);
  }, [first, router]);
  if (!permissions || first) return <Skeleton className="h-64 w-full" />;
  return (
    <EmptyState
      icon={BarChart3}
      title="Not available to you"
      description="Your role doesn't include reports."
    />
  );
}

/** The header's branch (null: every branch the user can see) and its label. */
export function useReportBranch() {
  const branchId = useSessionStore((s) => s.branchId);
  const branchName = useSessionStore(
    (s) => s.me?.branches.find((b) => b.id === s.branchId)?.name ?? null,
  );
  return { branchId: branchId ?? undefined, branchLabel: branchName ?? 'All branches' };
}

/** A report period, this month to date by default, with its validation. */
export function usePeriod() {
  const ctx = useFormatContext();
  const today = localDate(new Date(), ctx.timeZone);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const invalid = !from || !to || to < from;
  const tooLong = !invalid && addDays(from, MAX_PERIOD_REPORT_DAYS - 1) < to;
  return { today, from, to, setFrom, setTo, invalid, tooLong, ready: !invalid && !tooLong };
}
export type Period = ReturnType<typeof usePeriod>;

/** From/to pickers with the usual presets. */
export function PeriodPicker({ period }: { period: Period }) {
  const { today, from, to, setFrom, setTo } = period;
  const set = (a: string, b: string) => {
    setFrom(a);
    setTo(b);
  };
  const lastMonth = monthRange(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7));
  const presets: [string, () => void][] = [
    ['This month', () => set(`${today.slice(0, 7)}-01`, today)],
    ['Last month', () => set(lastMonth.start, lastMonth.end)],
    ['Last 30 days', () => set(addDays(today, -29), today)],
    ['This year', () => set(`${today.slice(0, 4)}-01-01`, today)],
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="report-from">From</Label>
          <Input
            id="report-from"
            type="date"
            value={from}
            max={today}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-to">To</Label>
          <Input
            id="report-to"
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {presets.map(([label, apply]) => (
            <Button key={label} variant="outline" size="sm" onClick={apply}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      {period.invalid && <FormAlert>The end date is before the start date.</FormAlert>}
      {period.tooLong && (
        <FormAlert>A report covers at most {MAX_PERIOD_REPORT_DAYS} days.</FormAlert>
      )}
    </div>
  );
}

/** CSV and Excel downloads of a report, for roles holding reports.export. */
export function ExportButtons({
  name,
  params,
  disabled,
}: {
  name: ReportName;
  params: object;
  disabled?: boolean;
}) {
  const canExport = usePermission('reports.export');
  const exporter = useExportReport();
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  if (!canExport) return null;
  const run = (format: ExportFormat) => {
    setBusy(format);
    exporter.mutate(
      { name, params, format },
      {
        onError: (error) => toast.error(errorMessage(error)),
        onSettled: () => setBusy(null),
      },
    );
  };
  return (
    <div className="flex gap-2">
      {(['csv', 'xlsx'] as const).map((format) => (
        <Button
          key={format}
          variant="outline"
          size="sm"
          disabled={disabled || busy !== null}
          onClick={() => run(format)}
        >
          {busy === format ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <Download aria-hidden />
          )}
          {format === 'csv' ? 'CSV' : 'Excel'}
        </Button>
      ))}
    </div>
  );
}

/** Page header + section nav shared by every report. */
export function ReportPage({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} actions={actions} />
      <ReportsNav />
      {children}
    </div>
  );
}
