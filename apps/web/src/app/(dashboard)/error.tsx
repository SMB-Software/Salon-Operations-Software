'use client';

import { ErrorState } from '@/components/shared/error-state';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorState reference={error.digest} onRetry={reset} className="my-12" />;
}
