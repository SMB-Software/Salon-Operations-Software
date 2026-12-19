import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

interface HealthResult {
  status: 'ok' | 'error' | 'shutting_down';
  info?: Record<string, { status: 'up' | 'down' }>;
}

/** Live readiness of the API and its database: GET /health/ready. */
export function useApiReadiness() {
  return useQuery({
    queryKey: ['system', 'readiness'],
    queryFn: () => api.get<HealthResult>('/health/ready'),
    refetchInterval: 30_000,
    retry: false,
  });
}
