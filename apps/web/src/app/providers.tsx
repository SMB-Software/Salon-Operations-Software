'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { SessionBootstrap } from '@/features/auth/components/session-bootstrap';
import { LocaleProvider } from '@/i18n/locale-provider';
import { createQueryClient } from '@/lib/query-client';
import { useUiStore } from '@/stores/ui-store';

export function Providers({ children }: { children: React.ReactNode }) {
  // One client per browser session (and per request on the server).
  const [queryClient] = useState(createQueryClient);
  useEffect(() => {
    void useUiStore.persist.rehydrate();
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <SessionBootstrap />
        {children}
        <Toaster />
      </LocaleProvider>
    </QueryClientProvider>
  );
}
