import { CalendarCheck, CreditCard, UserPlus, Users } from 'lucide-react';
import { StatCard } from '@/components/shared/stat-card';

/**
 * Dashboard KPI tiles. Values stay empty until the modules that produce them
 * exist; no sample numbers are shown, so nothing here can be mistaken for real data.
 */
const KPIS = [
  {
    label: "Today's appointments",
    icon: CalendarCheck,
    hint: 'Available with Appointments (Phase 2)',
  },
  { label: "Today's revenue", icon: CreditCard, hint: 'Available with Point of sale (Phase 3)' },
  { label: 'New clients this month', icon: UserPlus, hint: 'Available with Clients (Phase 2)' },
  { label: 'Staff on duty', icon: Users, hint: 'Available with Staff (Phase 2)' },
] as const;

export function KpiOverview() {
  return (
    <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {KPIS.map((kpi) => (
        <StatCard key={kpi.label} label={kpi.label} icon={kpi.icon} value={null} hint={kpi.hint} />
      ))}
    </section>
  );
}
