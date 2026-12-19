'use client';

import { Activity, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { useApiReadiness } from '../api/use-api-health';

/** Real connectivity check against the API — the one live data source in Phase 0. */
export function SystemStatusCard() {
  const { data, error, isPending, isFetching, refetch } = useApiReadiness();

  const apiReachable = !(error instanceof ApiError && error.code === 'NETWORK_ERROR');
  const databaseUp = data?.info?.database?.status === 'up';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="size-4 text-primary" aria-hidden />
          System status
        </CardTitle>
        <CardDescription>Live check of the API and database.</CardDescription>
        <CardAction>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Refresh status"
          >
            <RefreshCw className={isFetching ? 'animate-spin' : undefined} />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        ) : (
          <dl className="space-y-3 text-sm">
            <StatusRow label="API" ok={apiReachable} okText="Online" failText="Unreachable" />
            <StatusRow
              label="Database"
              ok={databaseUp}
              okText="Connected"
              failText={apiReachable ? 'Not connected' : 'Unknown'}
            />
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function StatusRow({
  label,
  ok,
  okText,
  failText,
}: {
  label: string;
  ok: boolean;
  okText: string;
  failText: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>
        <Badge variant={ok ? 'success' : 'destructive'}>
          <span
            className={`size-1.5 rounded-full ${ok ? 'bg-success' : 'bg-destructive'}`}
            aria-hidden
          />
          {ok ? okText : failText}
        </Badge>
      </dd>
    </div>
  );
}
