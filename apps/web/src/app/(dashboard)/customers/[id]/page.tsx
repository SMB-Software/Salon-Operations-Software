import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { CustomerProfile } from '@/features/customers/components/customer-profile';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Client' };

async function Profile({ params }: { params: PageProps<'/customers/[id]'>['params'] }) {
  const { id } = await params;
  return <CustomerProfile id={id} />;
}

export default function Page({ params }: PageProps<'/customers/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <Profile params={params} />
    </Suspense>
  );
}
