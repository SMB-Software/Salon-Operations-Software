import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { PayslipView } from '@/features/payroll/components/payslip-view';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation.
export const instant = false;

export const metadata: Metadata = { title: 'Payslip' };

async function Payslip({ params }: { params: PageProps<'/payroll/payslips/[id]'>['params'] }) {
  const { id } = await params;
  return <PayslipView id={id} />;
}

export default function Page({ params }: PageProps<'/payroll/payslips/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[36rem] w-full max-w-xl" />}>
      <Payslip params={params} />
    </Suspense>
  );
}
