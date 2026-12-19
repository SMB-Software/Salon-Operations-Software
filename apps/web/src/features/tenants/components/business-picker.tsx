'use client';

import { Building2, ChevronRight, Loader2, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormAlert } from '@/components/shared/form-alert';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/form-errors';
import { useSwitchTenant } from '@/lib/session';
import { useSessionStore } from '@/stores/session-store';

/** "Which business?" for people who belong to several (or whose last one ended). */
export function BusinessPicker() {
  const router = useRouter();
  const tenants = useSessionStore((s) => s.me?.tenants ?? []);
  const switchTenant = useSwitchTenant();

  return (
    <div className="space-y-4">
      <ul className="divide-y rounded-lg border bg-card">
        {tenants.map((tenant) => (
          <li key={tenant.id}>
            <button
              type="button"
              disabled={switchTenant.isPending}
              onClick={() =>
                switchTenant.mutate(tenant.id, { onSuccess: () => router.replace('/dashboard') })
              }
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Building2 className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{tenant.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {tenant.roles.join(', ')}
                </span>
              </span>
              {switchTenant.isPending && switchTenant.variables === tenant.id ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              )}
            </button>
          </li>
        ))}
      </ul>
      {switchTenant.error && <FormAlert>{errorMessage(switchTenant.error)}</FormAlert>}
      <Button asChild variant="outline" className="w-full">
        <Link href="/onboarding">
          <Plus aria-hidden />
          Create another business
        </Link>
      </Button>
    </div>
  );
}
