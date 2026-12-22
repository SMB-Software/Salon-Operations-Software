import { Injectable } from '@nestjs/common';
import { SystemPrismaService } from '../../database/system-prisma.service.js';

export interface CampaignRef {
  id: string;
  tenantId: string;
  status: 'SCHEDULED' | 'SENDING';
}

/**
 * Campaign reads across businesses for the worker (ADR-022), on the system
 * connection. Its grants cover only campaigns' id, tenant, status and
 * schedule: each campaign is then handled inside its business.
 */
@Injectable()
export class MarketingCrossTenant {
  constructor(private readonly system: SystemPrismaService) {}

  /** Scheduled campaigns that are due, and campaigns being sent (to finish them). */
  async campaignsToProcess(now: Date, limit = 200): Promise<CampaignRef[]> {
    const rows = await this.system.campaign.findMany({
      where: {
        OR: [{ status: 'SCHEDULED', scheduledAt: { lte: now } }, { status: 'SENDING' }],
      },
      select: { id: true, tenantId: true, status: true },
      orderBy: { scheduledAt: 'asc' },
      take: limit,
    });
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenantId,
      status: r.status as CampaignRef['status'],
    }));
  }
}
