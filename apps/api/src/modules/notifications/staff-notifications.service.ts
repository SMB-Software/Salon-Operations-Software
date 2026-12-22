import { Injectable } from '@nestjs/common';
import type { StaffInbox, StaffNotificationKind } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export interface StaffNoticeInput {
  kind: StaffNotificationKind;
  /** Who sees it: holders of this permission (at the branch, when one is given). */
  permission: string;
  branchId?: string | null;
  title: string;
  body: string;
  link?: string | null;
  /** One notice per key and business (a repeated sweep adds nothing). */
  dedupeKey: string;
}

/** Notices older than this drop out of the inbox. */
const INBOX_DAYS = 30;
const INBOX_LIMIT = 50;

/**
 * The staff inbox (in-app notifications). A notice is addressed to a
 * permission and optionally a branch, not to people: whoever holds the
 * permission there sees it, now or after joining, and each person marks it
 * read for themselves.
 */
@Injectable()
export class StaffNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Adds a notice in the caller's transaction; false if its key was used already. */
  async post(tx: Tx, tenantId: string, notice: StaffNoticeInput): Promise<boolean> {
    const created = await tx.staffNotification.createMany({
      data: [
        {
          tenantId,
          kind: notice.kind,
          permission: notice.permission,
          branchId: notice.branchId ?? null,
          title: notice.title.slice(0, 150),
          body: notice.body.slice(0, 1000),
          link: notice.link ?? null,
          dedupeKey: notice.dedupeKey,
        },
      ],
      skipDuplicates: true,
    });
    return created.count > 0;
  }

  /** The caller's inbox: notices for permissions they hold, at branches they can access. */
  inbox(unreadOnly = false): Promise<StaffInbox> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const principal = RequestContext.requirePrincipal();
      const allowed = RequestContext.branchFilter();
      const where: Prisma.StaffNotificationWhereInput = {
        tenantId,
        permission: { in: [...principal.permissions] },
        createdAt: { gte: new Date(Date.now() - INBOX_DAYS * 86_400_000) },
        ...(allowed ? { OR: [{ branchId: null }, { branchId: { in: [...allowed] } }] } : {}),
      };
      const unreadWhere = { ...where, reads: { none: { userId: principal.userId } } };
      const rows = await tx.staffNotification.findMany({
        where: unreadOnly ? unreadWhere : where,
        include: {
          branch: { select: { id: true, name: true } },
          reads: { where: { userId: principal.userId }, select: { userId: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: INBOX_LIMIT,
      });
      const unread = await tx.staffNotification.count({ where: unreadWhere });
      return {
        items: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          body: r.body,
          link: r.link,
          branch: r.branch,
          read: r.reads.length > 0,
          createdAt: r.createdAt.toISOString(),
        })),
        unread,
      };
    });
  }

  /** Marks notices read for the caller (ids they cannot see are ignored). */
  markRead(ids: string[] | 'all'): Promise<{ unread: number }> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const principal = RequestContext.requirePrincipal();
      const allowed = RequestContext.branchFilter();
      const visible: Prisma.StaffNotificationWhereInput = {
        tenantId,
        permission: { in: [...principal.permissions] },
        ...(allowed ? { OR: [{ branchId: null }, { branchId: { in: [...allowed] } }] } : {}),
        reads: { none: { userId: principal.userId } },
      };
      const targets = await tx.staffNotification.findMany({
        where: ids === 'all' ? visible : { ...visible, id: { in: ids } },
        select: { id: true },
        take: 1000,
      });
      if (targets.length) {
        await tx.staffNotificationRead.createMany({
          data: targets.map((t) => ({ tenantId, notificationId: t.id, userId: principal.userId })),
          skipDuplicates: true,
        });
      }
      const unread = await tx.staffNotification.count({
        where: { ...visible, createdAt: { gte: new Date(Date.now() - INBOX_DAYS * 86_400_000) } },
      });
      return { unread };
    });
  }
}
