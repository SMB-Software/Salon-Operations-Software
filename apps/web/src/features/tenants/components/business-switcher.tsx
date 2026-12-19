'use client';

import { Building2, Check, ChevronsUpDown, MapPin, Plus } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { errorMessage } from '@/lib/form-errors';
import { useSwitchTenant } from '@/lib/session';
import { useSessionStore } from '@/stores/session-store';

/** Header: the active business, and a menu to switch to another. */
export function BusinessSwitcher() {
  const t = useTranslations('shell');
  const me = useSessionStore((s) => s.me);
  const switchTenant = useSwitchTenant();
  if (!me?.activeTenant) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 max-w-[14rem] gap-2 px-2"
          aria-label={t('switchBusiness')}
        >
          <Building2 className="text-primary" aria-hidden />
          <span className="truncate font-semibold">{me.activeTenant.name}</span>
          <ChevronsUpDown className="opacity-50" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{t('switchBusiness')}</DropdownMenuLabel>
        {me.tenants.map((tenant) => (
          <DropdownMenuItem
            key={tenant.id}
            disabled={switchTenant.isPending}
            onSelect={() => {
              if (tenant.id === me.activeTenant?.id) return;
              switchTenant.mutate(tenant.id, {
                onSuccess: () => toast.success(`Switched to ${tenant.name}`),
                onError: (error) => toast.error(errorMessage(error)),
              });
            }}
          >
            <span className="min-w-0 flex-1 truncate">{tenant.name}</span>
            {tenant.id === me.activeTenant?.id && <Check aria-hidden />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/onboarding">
            <Plus aria-hidden />
            {t('createBusiness')}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ALL = '__all__';

/**
 * Header: the branch you're working in. Phase 2+ screens (calendar, POS)
 * read it from the session store; lists show everything you can access.
 */
export function BranchSwitcher() {
  const t = useTranslations('shell');
  const branches = useSessionStore((s) => s.me?.branches ?? []);
  const branchAccess = useSessionStore((s) => s.me?.branchAccess);
  const branchId = useSessionStore((s) => s.branchId);
  const setBranch = useSessionStore((s) => s.setBranch);
  if (!branches.length) return null;

  const canSeeAll = branchAccess === 'ALL' || branches.length > 1;
  return (
    <Select
      value={branchId ?? (canSeeAll ? ALL : branches[0]!.id)}
      onValueChange={(value) => setBranch(value === ALL ? null : value)}
    >
      <SelectTrigger
        size="sm"
        className="hidden w-auto min-w-[9rem] gap-1.5 sm:flex"
        aria-label={t('branch')}
      >
        <MapPin className="text-muted-foreground" aria-hidden />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start">
        {canSeeAll && <SelectItem value={ALL}>{t('allBranches')}</SelectItem>}
        {branches.map((branch) => (
          <SelectItem key={branch.id} value={branch.id}>
            {branch.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
