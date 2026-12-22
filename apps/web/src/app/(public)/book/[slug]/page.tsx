import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { PublicBookingPage } from '@/features/online-booking/components/public-booking-page';

// The page loads the business's times in the browser (they change by the minute).
export const instant = false;

export const metadata: Metadata = { title: 'Book online' };

async function Booking({ params }: PageProps<'/book/[slug]'>) {
  const { slug } = await params;
  return <PublicBookingPage slug={slug} />;
}

export default function Page(props: PageProps<'/book/[slug]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem] w-full" />}>
      <Booking {...props} />
    </Suspense>
  );
}
