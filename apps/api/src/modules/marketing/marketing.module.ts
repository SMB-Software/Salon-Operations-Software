import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { CampaignsService } from './campaigns.service.js';
import { MarketingController } from './marketing.controller.js';
import { MarketingCrossTenant } from './marketing.cross-tenant.js';
import { SegmentsService } from './segments.service.js';

/**
 * Marketing (Phase 8, BR-N2): customer segments and campaigns. Campaign
 * messages are planned and sent by notifications (consent, opt-out footer,
 * delivery tracking); this module chooses who gets them and when.
 */
@Module({
  imports: [NotificationsModule, BranchesModule],
  controllers: [MarketingController],
  providers: [SegmentsService, CampaignsService, MarketingCrossTenant],
})
export class MarketingModule {}
