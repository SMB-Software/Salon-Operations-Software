'use client';

import type { StaffNotification } from '@salon/shared';
import { Bell, CheckCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatDateTime } from '@/lib/format';
import { useFormatContext } from '@/lib/session';
import { cn } from '@/lib/utils';
import { useSessionStore } from '@/stores/session-store';
import { useInbox, useMarkRead } from '../api/use-notifications';

/**
 * The staff inbox in the header: low stock, campaigns sent, messages that
 * could not be sent. Each notice is addressed to a permission, so everyone
 * sees what concerns their work; each person marks their own as read.
 */
export function InboxBell() {
  const t = useTranslations('shell');
  const ctx = useFormatContext();
  const router = useRouter();
  const tenantId = useSessionStore((s) => s.me?.activeTenant?.id ?? null);
  const inbox = useInbox(Boolean(tenantId));
  const markRead = useMarkRead();
  const unread = inbox.data?.unread ?? 0;
  const items = inbox.data?.items ?? [];

  const open = (notice: StaffNotification) => {
    if (!notice.read) markRead.mutate([notice.id]);
    if (notice.link) router.push(notice.link);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative"
          aria-label={unread ? `${t('notifications')} (${unread})` : t('notifications')}
        >
          <Bell />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <div className="flex items-center justify-between gap-2 pr-1">
          <DropdownMenuLabel>{t('notifications')}</DropdownMenuLabel>
          {unread > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => markRead.mutate('all')}
            >
              <CheckCheck aria-hidden />
              Mark all read
            </Button>
          )}
        </div>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            Nothing new. Low stock, sent campaigns and failed messages show up here.
          </p>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            {items.map((notice) => (
              <DropdownMenuItem
                key={notice.id}
                className="flex-col items-start gap-0.5 py-2"
                onSelect={() => open(notice)}
              >
                <span className={cn('text-sm', !notice.read && 'font-semibold')}>
                  {!notice.read && (
                    <span
                      className="mr-1.5 inline-block size-2 rounded-full bg-primary"
                      aria-hidden
                    />
                  )}
                  {notice.title}
                </span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{notice.body}</span>
                <span className="text-[11px] text-muted-foreground">
                  {notice.branch ? `${notice.branch.name} · ` : ''}
                  {formatDateTime(notice.createdAt, ctx)}
                </span>
              </DropdownMenuItem>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
