import { CalendarDays } from 'lucide-react';
import type { Metadata } from 'next';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { KpiOverview } from '@/features/dashboard/components/kpi-overview';
import { SystemStatusCard } from '@/features/dashboard/components/system-status-card';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Dashboard' };

export default function DashboardPage() {
  return (
    <div className="space-y-8">
      <PageHeader title="Dashboard" description="An overview of today across your business." />

      <KpiOverview />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Today&apos;s schedule</CardTitle>
            <CardDescription>Upcoming appointments across your branches.</CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={CalendarDays}
              title="No schedule yet"
              description="The appointment calendar arrives with the Appointments module in Phase 2."
            />
          </CardContent>
        </Card>
        <SystemStatusCard />
      </div>
    </div>
  );
}
