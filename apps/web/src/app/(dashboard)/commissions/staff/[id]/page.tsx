import { isMonth } from '@salon/shared';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { CommissionStatementView } from '@/features/commissions/components/commission-statement';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Commission statement' };

async function Statement({ params, searchParams }: PageProps<'/commissions/staff/[id]'>) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const month = isMonth(query.month) ? query.month : undefined;
  return <CommissionStatementView employeeId={id} initialMonth={month} />;
}

export default function Page(props: PageProps<'/commissions/staff/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <Statement {...props} />
    </Suspense>
  );
}
