import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { InvoiceDetail } from '@/features/sales/components/invoice-detail';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Invoice' };

async function Detail({ params }: { params: PageProps<'/sales/invoices/[id]'>['params'] }) {
  const { id } = await params;
  return <InvoiceDetail id={id} />;
}

export default function Page({ params }: PageProps<'/sales/invoices/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <Detail params={params} />
    </Suspense>
  );
}
