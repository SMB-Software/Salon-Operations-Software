'use client';

import { LogOut, MonitorSmartphone, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { initials } from '@/lib/format';
import { useSessionStore } from '@/stores/session-store';
import { useSignOut } from '../api/use-auth';

/** Header: who is signed in, the account page and sign-out. */
export function UserMenu() {
  const t = useTranslations('shell');
  const router = useRouter();
  const user = useSessionStore((s) => s.me?.user);
  const signOut = useSignOut();
  if (!user) return null;

  const leave = (everywhere: boolean) =>
    signOut.mutate(everywhere, { onSettled: () => router.replace('/login') });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={t('account')}>
          <Avatar className="size-8">
            <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
              {initials(user.fullName)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate font-medium">{user.fullName}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account">
            <UserRound aria-hidden />
            {t('account')}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => leave(false)} disabled={signOut.isPending}>
          <LogOut aria-hidden />
          {t('signOut')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => leave(true)} disabled={signOut.isPending}>
          <MonitorSmartphone aria-hidden />
          {t('signOutEverywhere')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
