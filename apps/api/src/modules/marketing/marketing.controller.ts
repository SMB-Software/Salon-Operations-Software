import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type Campaign,
  type CustomerSegment,
  MESSAGE_CHANNELS,
  type MessageChannel,
  type SegmentPreview,
} from '@salon/shared';
import { IsIn, IsOptional } from 'class-validator';
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CampaignsService } from './campaigns.service.js';
import {
  CreateCampaignDto,
  CreateSegmentDto,
  ListCampaignsQuery,
  ListSegmentsQuery,
  PreviewSegmentDto,
  SendCampaignDto,
  UpdateCampaignDto,
  UpdateSegmentDto,
} from './dto/marketing.dto.js';
import { SegmentsService } from './segments.service.js';

class ReachQuery {
  @IsOptional()
  @IsIn(MESSAGE_CHANNELS)
  channel?: MessageChannel;
}

@ApiTags('Marketing')
@ApiBearerAuth('access-token')
@Controller()
export class MarketingController {
  constructor(
    private readonly segments: SegmentsService,
    private readonly campaigns: CampaignsService,
  ) {}

  // Segments ------------------------------------------------------------------

  @Get('customer-segments')
  @RequirePermissions('marketing.view')
  listSegments(@Query() query: ListSegmentsQuery): Promise<PaginatedResult<CustomerSegment>> {
    return this.segments.list(query);
  }

  @Post('customer-segments/preview')
  @HttpCode(200)
  @RequirePermissions('marketing.view')
  @ApiOperation({ summary: 'How many clients match rules, and how many a campaign could reach' })
  previewSegment(@Body() dto: PreviewSegmentDto): Promise<SegmentPreview> {
    return this.segments.preview(dto);
  }

  @Get('customer-segments/:id')
  @RequirePermissions('marketing.view')
  getSegment(@Param('id', ParseUUIDPipe) id: string): Promise<CustomerSegment> {
    return this.segments.get(id);
  }

  @Get('customer-segments/:id/reach')
  @RequirePermissions('marketing.view')
  @ApiOperation({ summary: 'Counts of a saved segment (reachable on a channel)' })
  reach(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ReachQuery,
  ): Promise<SegmentPreview> {
    return this.segments.previewSaved(id, query.channel ?? null);
  }

  @Post('customer-segments')
  @RequirePermissions('marketing.manage')
  createSegment(@Body() dto: CreateSegmentDto): Promise<CustomerSegment> {
    return this.segments.create(dto);
  }

  @Patch('customer-segments/:id')
  @RequirePermissions('marketing.manage')
  updateSegment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSegmentDto,
  ): Promise<CustomerSegment> {
    return this.segments.update(id, dto);
  }

  // Campaigns -----------------------------------------------------------------

  @Get('campaigns')
  @RequirePermissions('marketing.view')
  listCampaigns(@Query() query: ListCampaignsQuery): Promise<PaginatedResult<Campaign>> {
    return this.campaigns.list(query);
  }

  @Get('campaigns/:id')
  @RequirePermissions('marketing.view')
  getCampaign(@Param('id', ParseUUIDPipe) id: string): Promise<Campaign> {
    return this.campaigns.get(id);
  }

  @Post('campaigns')
  @RequirePermissions('marketing.manage')
  createCampaign(@Body() dto: CreateCampaignDto): Promise<Campaign> {
    return this.campaigns.create(dto);
  }

  @Patch('campaigns/:id')
  @RequirePermissions('marketing.manage')
  updateCampaign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCampaignDto,
  ): Promise<Campaign> {
    return this.campaigns.update(id, dto);
  }

  @Post('campaigns/:id/send')
  @HttpCode(200)
  @RequirePermissions('marketing.manage')
  @ApiOperation({ summary: 'Send now, or schedule with scheduledAt' })
  send(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SendCampaignDto): Promise<Campaign> {
    return this.campaigns.send(id, dto);
  }

  @Post('campaigns/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('marketing.manage')
  @ApiOperation({ summary: 'Stop a campaign: messages not yet sent are withdrawn' })
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<Campaign> {
    return this.campaigns.cancel(id);
  }
}
