import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { ReceiptView } from '@/features/sales/components/receipt-view';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation.
export const instant = false;

export const metadata: Metadata = { title: 'Receipt' };

async function Receipt({
  params,
}: {
  params: PageProps<'/sales/invoices/[id]/receipt'>['params'];
}) {
  const { id } = await params;
  return <ReceiptView id={id} />;
}

export default function Page({ params }: PageProps<'/sales/invoices/[id]/receipt'>) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[32rem] w-full max-w-sm" />}>
      <Receipt params={params} />
    </Suspense>
  );
}
