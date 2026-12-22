import { Inject, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import {
  CAMPAIGN_VARIABLES,
  type Campaign as CampaignDto,
  type CampaignStats,
  type MessageChannel,
  type SegmentRules,
  unknownPlaceholders,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { ValidationFailedException } from '../../common/validation/validation.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Campaign, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { JOB_QUEUE, type JobQueue } from '../jobs/job-queue.js';
import { JobsService } from '../jobs/jobs.service.js';
import { NotificationSender } from '../notifications/notification-sender.js';
import { NotificationSettingsService } from '../notifications/notification-settings.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { StaffNotificationsService } from '../notifications/staff-notifications.service.js';
import type {
  CreateCampaignDto,
  ListCampaignsQuery,
  SendCampaignDto,
  UpdateCampaignDto,
} from './dto/marketing.dto.js';
import { MarketingCrossTenant } from './marketing.cross-tenant.js';
import { SegmentsService } from './segments.service.js';

type Tx = Prisma.TransactionClient;
type CampaignRow = Campaign & { segment: { id: string; name: string } };

export const DISPATCH_JOB = 'campaign.dispatch';
/** Recipients planned per transaction. */
const DISPATCH_BATCH = 200;
/** A campaign still being planned after this long has lost its job: plan it again. */
const DISPATCH_STALE_MS = 10 * 60_000;

/**
 * Campaigns (BR-N2): a message to the clients of a segment, on one channel.
 * Only clients who agreed to marketing on that channel get it (consent is
 * checked when the campaign goes out and again when each message is sent);
 * every message carries a way to opt out.
 *
 * Lifecycle: DRAFT → (SCHEDULED →) SENDING → SENT, or CANCELLED before it
 * is sent. Going out ("dispatch") plans one message per reachable client
 * (idempotent: one per client and campaign), then the campaign is SENT once
 * none of its messages is waiting.
 */
@Injectable()
export class CampaignsService implements OnModuleInit {
  private readonly logger = new Logger('Campaigns');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly segments: SegmentsService,
    private readonly settings: NotificationSettingsService,
    private readonly notifications: NotificationsService,
    private readonly sender: NotificationSender,
    private readonly staff: StaffNotificationsService,
    private readonly crossTenant: MarketingCrossTenant,
    private readonly jobs: JobsService,
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
  ) {}

  onModuleInit(): void {
    this.queue.handle(DISPATCH_JOB, async (data) => {
      await this.dispatch(String(data.tenantId), String(data.campaignId));
    });
    this.sender.onCampaignMessageFinal((tx, tenantId, campaignId) =>
      this.completeIfDone(tx, tenantId, campaignId).then(() => undefined),
    );
    this.jobs.registerTask({
      name: 'campaigns',
      everyMs: 60_000,
      run: (now) => this.processDue(now),
    });
  }

  // ---------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------

  list(query: ListCampaignsQuery): Promise<PaginatedResult<CampaignDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const where: Prisma.CampaignWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.status ? { status: query.status } : {}),
        ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
      };
      // One connection per transaction: queries run one after the other.
      const rows = await tx.campaign.findMany({
        where,
        include: { segment: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.campaign.count({ where });
      const stats = await this.stats(tx, rows);
      return PaginatedResult.of(
        rows.map((r) => toCampaignDto(r, stats.get(r.id))),
        total,
        query,
      );
    });
  }

  get(id: string): Promise<CampaignDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.find(tx, id);
      return toCampaignDto(row, (await this.stats(tx, [row])).get(row.id));
    });
  }

  create(dto: CreateCampaignDto): Promise<CampaignDto> {
    const tenantId = RequestContext.requireTenantId();
    const principal = RequestContext.requirePrincipal();
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.liveSegment(tx, dto.segmentId);
      const subject = dto.channel === 'EMAIL' ? (dto.subject ?? null) : null;
      validateContent(dto.channel, subject, dto.body);
      const row = await tx.campaign.create({
        data: {
          tenantId,
          segmentId: dto.segmentId,
          name: dto.name,
          channel: dto.channel,
          subject,
          body: dto.body,
          createdById: principal.userId,
          createdByName: principal.fullName,
        },
        include: { segment: { select: { id: true, name: true } } },
      });
      await this.audit.record(tx, {
        action: 'campaign.created',
        entityType: 'campaign',
        entityId: row.id,
        after: { name: row.name, channel: row.channel, segmentId: row.segmentId },
      });
      return toCampaignDto(row);
    });
  }

  /** Changes a draft or scheduled campaign. */
  update(id: string, dto: UpdateCampaignDto): Promise<CampaignDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      if (before.status !== 'DRAFT' && before.status !== 'SCHEDULED') {
        throw conflict('CAMPAIGN_LOCKED', 'Only a draft or scheduled campaign can be changed');
      }
      if (dto.segmentId && dto.segmentId !== before.segmentId) {
        await this.liveSegment(tx, dto.segmentId);
      }
      const channel = dto.channel ?? before.channel;
      const subject =
        channel === 'EMAIL' ? (dto.subject !== undefined ? dto.subject : before.subject) : null;
      const body = dto.body ?? before.body;
      validateContent(channel, subject, body);
      const row = await tx.campaign.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.segmentId !== undefined ? { segmentId: dto.segmentId } : {}),
          channel,
          subject,
          body,
        },
        include: { segment: { select: { id: true, name: true } } },
      });
      await this.audit.record(tx, {
        action: 'campaign.updated',
        entityType: 'campaign',
        entityId: id,
        before: pickContent(before),
        after: pickContent(row),
      });
      return toCampaignDto(row);
    });
  }

  /** Sends now, or schedules for later. */
  async send(id: string, dto: SendCampaignDto): Promise<CampaignDto> {
    const tenantId = RequestContext.requireTenantId();
    const at = dto.scheduledAt ? new Date(dto.scheduledAt) : null;
    const later = at !== null && at.getTime() > Date.now() + 60_000;
    const row = await this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      if (before.status !== 'DRAFT' && before.status !== 'SCHEDULED') {
        throw conflict('CAMPAIGN_LOCKED', 'This campaign was sent or cancelled already');
      }
      await this.liveSegment(tx, before.segmentId);
      await this.assertChannelUsable(tx, tenantId, before.channel);
      const updated = await tx.campaign.update({
        where: { id },
        data: later
          ? { status: 'SCHEDULED', scheduledAt: at }
          : { status: 'SENDING', scheduledAt: before.scheduledAt, startedAt: new Date() },
        include: { segment: { select: { id: true, name: true } } },
      });
      await this.audit.record(tx, {
        action: later ? 'campaign.scheduled' : 'campaign.sent',
        entityType: 'campaign',
        entityId: id,
        metadata: { channel: before.channel, scheduledAt: at?.toISOString() ?? null },
      });
      return updated;
    });
    if (!later) await this.queueDispatch(tenantId, id);
    return toCampaignDto(row);
  }

  /** Stops a campaign: messages not yet sent are withdrawn; sent ones stay sent. */
  cancel(id: string): Promise<CampaignDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      if (before.status === 'SENT' || before.status === 'CANCELLED') {
        throw conflict('CAMPAIGN_LOCKED', 'This campaign was sent or cancelled already');
      }
      const withdrawn = await tx.notification.updateMany({
        where: { tenantId: before.tenantId, campaignId: id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      const row = await tx.campaign.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
        include: { segment: { select: { id: true, name: true } } },
      });
      await this.audit.record(tx, {
        action: 'campaign.cancelled',
        entityType: 'campaign',
        entityId: id,
        metadata: { previousStatus: before.status, withdrawnMessages: withdrawn.count },
      });
      return toCampaignDto(row, (await this.stats(tx, [row])).get(id));
    });
  }

  // ---------------------------------------------------------------------------
  // Going out (worker)
  // ---------------------------------------------------------------------------

  /**
   * Plans the campaign's messages, a batch per transaction, and queues them.
   * Safe to run again (lost job, crash): a client already planned keeps
   * their message.
   */
  async dispatch(tenantId: string, campaignId: string): Promise<void> {
    const start = await this.prisma.withTenant(tenantId, async (tx) => {
      const campaign = await tx.campaign.findFirst({
        where: { tenantId, id: campaignId },
        include: { segment: { select: { rules: true } } },
      });
      if (!campaign || campaign.status !== 'SENDING' || campaign.recipientCount !== null) {
        return null;
      }
      const ids = await this.segments.reachableIds(
        tx,
        tenantId,
        campaign.segment.rules as SegmentRules,
        campaign.channel,
      );
      return { campaign, ids };
    });
    if (!start) return;
    const { campaign, ids } = start;

    for (let i = 0; i < ids.length; i += DISPATCH_BATCH) {
      const batch = ids.slice(i, i + DISPATCH_BATCH);
      const planned = await this.prisma.withTenant(tenantId, async (tx) => {
        const current = await tx.campaign.findFirst({
          where: { tenantId, id: campaignId },
          select: { status: true },
        });
        if (current?.status !== 'SENDING') return null; // cancelled meanwhile
        const out = [];
        for (const customerId of batch) {
          out.push(
            await this.notifications.plan(tx, {
              tenantId,
              purpose: 'MARKETING',
              event: 'campaign',
              customerId,
              branchId: null,
              campaignId,
              dedupeKey: `campaign:${campaignId}:${customerId}`,
              values: {},
              campaign: {
                channel: campaign.channel,
                subject: campaign.subject,
                body: campaign.body,
              },
              respectQuietHours: true,
            }),
          );
        }
        return out;
      });
      if (planned === null) return;
      await this.notifications.enqueue(tenantId, planned);
    }

    await this.prisma.withTenant(tenantId, async (tx) => {
      const recipients = await tx.notification.count({ where: { tenantId, campaignId } });
      const updated = await tx.campaign.updateMany({
        where: { tenantId, id: campaignId, status: 'SENDING', recipientCount: null },
        data: { recipientCount: recipients },
      });
      if (updated.count) await this.completeIfDone(tx, tenantId, campaignId);
    });
  }

  /**
   * Marks a campaign SENT once every message is final, and tells the
   * marketing team. Called after each campaign message ends and by the
   * periodic task (two messages ending at once may each still see the other).
   */
  async completeIfDone(tx: Tx, tenantId: string, campaignId: string): Promise<boolean> {
    const campaign = await tx.campaign.findFirst({ where: { tenantId, id: campaignId } });
    if (!campaign || campaign.status !== 'SENDING' || campaign.recipientCount === null) {
      return false;
    }
    const waiting = await tx.notification.count({
      where: { tenantId, campaignId, status: { in: ['PENDING', 'SENDING'] } },
    });
    if (waiting) return false;
    const done = await tx.campaign.updateMany({
      where: { tenantId, id: campaignId, status: 'SENDING' },
      data: { status: 'SENT', completedAt: new Date() },
    });
    if (!done.count) return false;
    const stats = (await this.stats(tx, [campaign])).get(campaignId) ?? emptyStats();
    const reached = stats.sent + stats.delivered;
    await this.staff.post(tx, tenantId, {
      kind: 'CAMPAIGN_SENT',
      permission: 'marketing.view',
      title: `Campaign "${campaign.name}" sent`,
      body:
        `${reached} of ${stats.recipients} messages sent` +
        (stats.failed ? `, ${stats.failed} failed` : '') +
        (stats.skipped ? `, ${stats.skipped} skipped (no consent or address)` : '') +
        '.',
      link: `/marketing?campaign=${campaignId}`,
      dedupeKey: `campaign-sent:${campaignId}`,
    });
    return true;
  }

  /** Every minute: starts due scheduled campaigns and finishes or resumes those being sent. */
  async processDue(now: Date): Promise<void> {
    const refs = await this.crossTenant.campaignsToProcess(now);
    for (const ref of refs) {
      try {
        if (ref.status === 'SCHEDULED') {
          const started = await this.prisma.withTenant(ref.tenantId, async (tx) => {
            const updated = await tx.campaign.updateMany({
              where: {
                tenantId: ref.tenantId,
                id: ref.id,
                status: 'SCHEDULED',
                scheduledAt: { lte: now },
              },
              data: { status: 'SENDING', startedAt: now },
            });
            return updated.count > 0;
          });
          if (started) await this.queueDispatch(ref.tenantId, ref.id);
          continue;
        }
        const resume = await this.prisma.withTenant(ref.tenantId, async (tx) => {
          const campaign = await tx.campaign.findFirst({
            where: { tenantId: ref.tenantId, id: ref.id },
            select: { recipientCount: true, startedAt: true },
          });
          if (!campaign) return false;
          if (campaign.recipientCount === null) {
            return (campaign.startedAt?.getTime() ?? 0) < now.getTime() - DISPATCH_STALE_MS;
          }
          await this.completeIfDone(tx, ref.tenantId, ref.id);
          return false;
        });
        if (resume) {
          await this.queueDispatch(
            ref.tenantId,
            ref.id,
            `:${Math.floor(now.getTime() / DISPATCH_STALE_MS)}`,
          );
        }
      } catch (error) {
        this.logger.error(`Campaign ${ref.id} could not be processed: ${(error as Error).message}`);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private queueDispatch(tenantId: string, campaignId: string, suffix = ''): Promise<void> {
    return this.queue.add(
      DISPATCH_JOB,
      { tenantId, campaignId },
      { jobId: `campaign:${campaignId}${suffix}` },
    );
  }

  private async find(tx: Tx, id: string): Promise<CampaignRow> {
    const row = await tx.campaign.findFirst({
      where: { tenantId: RequestContext.requireTenantId(), id },
      include: { segment: { select: { id: true, name: true } } },
    });
    if (!row) throw new NotFoundException('Campaign not found');
    return row;
  }

  private async liveSegment(tx: Tx, segmentId: string): Promise<void> {
    const segment = await this.segments.find(tx, segmentId).catch(() => null);
    if (!segment) throw businessRule('UNKNOWN_SEGMENT', 'Choose an existing segment');
    if (segment.archivedAt) throw businessRule('SEGMENT_ARCHIVED', 'This segment is archived');
  }

  private async assertChannelUsable(tx: Tx, tenantId: string, channel: MessageChannel) {
    const settings = await this.settings.effective(tx, tenantId);
    if (!settings.usable.has(channel)) {
      throw businessRule(
        'CHANNEL_UNAVAILABLE',
        `${channel === 'WHATSAPP' ? 'WhatsApp' : channel === 'SMS' ? 'SMS' : 'Email'} messages are turned off or not set up`,
      );
    }
  }

  private async stats(
    tx: Tx,
    rows: readonly { id: string; tenantId: string }[],
  ): Promise<Map<string, CampaignStats>> {
    const map = new Map<string, CampaignStats>();
    if (!rows.length) return map;
    const groups = await tx.notification.groupBy({
      by: ['campaignId', 'status'],
      where: { tenantId: rows[0]!.tenantId, campaignId: { in: rows.map((r) => r.id) } },
      _count: { _all: true },
    });
    for (const g of groups) {
      if (!g.campaignId) continue;
      const s = map.get(g.campaignId) ?? emptyStats();
      const n = g._count._all;
      s.recipients += n;
      switch (g.status) {
        case 'PENDING':
        case 'SENDING':
          s.pending += n;
          break;
        case 'SENT':
          s.sent += n;
          break;
        case 'DELIVERED':
        case 'READ':
          s.delivered += n;
          break;
        case 'FAILED':
          s.failed += n;
          break;
        case 'SKIPPED':
          s.skipped += n;
          break;
        case 'CANCELLED':
          s.cancelled += n;
          break;
      }
      map.set(g.campaignId, s);
    }
    return map;
  }
}

function emptyStats(): CampaignStats {
  return { recipients: 0, pending: 0, sent: 0, delivered: 0, failed: 0, skipped: 0, cancelled: 0 };
}

function validateContent(channel: MessageChannel, subject: string | null, body: string): void {
  const errors: Record<string, string[]> = {};
  const bad = unknownPlaceholders(body, CAMPAIGN_VARIABLES);
  if (bad.length) {
    errors.body = [`Unknown placeholders: ${bad.map((p) => `{{${p}}}`).join(', ')}`];
  }
  if (channel === 'EMAIL') {
    if (!subject) errors.subject = ['Emails need a subject'];
    else {
      const badSubject = unknownPlaceholders(subject, CAMPAIGN_VARIABLES);
      if (badSubject.length) {
        errors.subject = [`Unknown placeholders: ${badSubject.map((p) => `{{${p}}}`).join(', ')}`];
      }
    }
  }
  if (Object.keys(errors).length) throw new ValidationFailedException(errors);
}

function pickContent(row: Campaign) {
  return {
    name: row.name,
    segmentId: row.segmentId,
    channel: row.channel,
    subject: row.subject,
    body: row.body,
  };
}

export function toCampaignDto(row: CampaignRow, stats?: CampaignStats): CampaignDto {
  return {
    id: row.id,
    name: row.name,
    channel: row.channel,
    segment: row.segment,
    subject: row.subject,
    body: row.body,
    status: row.status,
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdBy: { userId: row.createdById, name: row.createdByName },
    stats: stats ?? emptyStats(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
