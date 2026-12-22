import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TestCheckout } from '@/features/online-booking/components/test-checkout';

export const instant = false;

export const metadata: Metadata = { title: 'Test payment', referrer: 'no-referrer' };

export default function Page() {
  return (
    <Suspense>
      <TestCheckout />
    </Suspense>
  );
}
