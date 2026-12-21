'use client';

import { QueryError } from '@/components/shared/query-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useFormatContext } from '@/lib/session';
import { useClientBenefits } from '../api/use-reports';
import { money, Panel } from './report-bits';
import {
  ExportButtons,
  PeriodPicker,
  ReportPage,
  useReportBranch,
  usePeriod,
} from './report-shell';

function Figures({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Packages, memberships, gift vouchers and points: what was sold in the
 * period, and what the business still owes its clients now.
 */
export function ClientBenefitsView() {
  const ctx = useFormatContext();
  const fmt = money(ctx);
  const { branchId, branchLabel } = useReportBranch();
  const period = usePeriod();
  const params = { branchId, from: period.from, to: period.to };
  const report = useClientBenefits(params, period.ready);
  const data = report.data;
  const n = (v: number) => v.toLocaleString(ctx.locale);

  return (
    <ReportPage
      title="Client benefits"
      description={`${branchLabel} · sold in the period, still owed now`}
      actions={<ExportButtons name="client-benefits" params={params} disabled={!period.ready} />}
    >
      <PeriodPicker period={period} />
      {report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : !data ? (
        period.ready && <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <Panel title="Packages" description="Prepaid sessions">
            <Figures
              rows={[
                ['Sold', `${n(data.packages.sold)} · ${fmt(data.packages.soldValue)}`],
                ['Sessions used', n(data.packages.sessionsUsed)],
                ['Active now', n(data.packages.active)],
                ['Sessions left now', n(data.packages.sessionsLeft)],
                ['Value of sessions left', fmt(data.packages.valueLeft)],
              ]}
            />
          </Panel>
          <Panel title="Memberships">
            <Figures
              rows={[
                ['Sold', `${n(data.memberships.sold)} · ${fmt(data.memberships.soldValue)}`],
                ['Active now', n(data.memberships.activeNow)],
              ]}
            />
          </Panel>
          <Panel title="Gift vouchers" description="Money held for clients until redeemed">
            <Figures
              rows={[
                ['Sold', `${n(data.giftVouchers.sold)} · ${fmt(data.giftVouchers.soldValue)}`],
                ['Redeemed', fmt(data.giftVouchers.redeemed)],
                ['Outstanding now', fmt(data.giftVouchers.outstanding)],
              ]}
            />
          </Panel>
          <Panel
            title="Loyalty points"
            description={
              data.loyalty.pointsBalance === null
                ? 'Balances are shown for all branches only'
                : undefined
            }
          >
            <Figures
              rows={[
                ['Earned', n(data.loyalty.pointsEarned)],
                ['Redeemed', n(data.loyalty.pointsRedeemed)],
                ...(data.loyalty.pointsBalance === null
                  ? []
                  : ([
                      ['Held by clients now', n(data.loyalty.pointsBalance)],
                      ['Worth', fmt(data.loyalty.balanceValue ?? '0')],
                    ] as [string, string][])),
              ]}
            />
          </Panel>
        </div>
      )}
    </ReportPage>
  );
}
