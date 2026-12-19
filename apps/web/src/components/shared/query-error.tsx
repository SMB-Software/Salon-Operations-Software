import { ApiError } from '@/lib/api-client';
import { ErrorState } from './error-state';

/** ErrorState for a failed query: the API message and request id as reference. */
export function QueryError({
  error,
  onRetry,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  if (error instanceof ApiError && error.status === 403) {
    return (
      <ErrorState
        title="Not available to you"
        message="Your role doesn't include access to this. Ask a business owner if you need it."
        className={className}
      />
    );
  }
  return (
    <ErrorState
      message={error instanceof ApiError ? error.message : undefined}
      reference={error instanceof ApiError ? error.requestId : undefined}
      onRetry={onRetry}
      className={className}
    />
  );
}
