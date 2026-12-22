import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { ManageBookingPage } from '@/features/online-booking/components/manage-booking-page';

// The booking is read in the browser with the private token in the link.
export const instant = false;

export const metadata: Metadata = { title: 'Your booking', referrer: 'no-referrer' };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <ManageBookingPage />
    </Suspense>
  );
}
