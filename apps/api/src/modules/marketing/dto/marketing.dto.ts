import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  CAMPAIGN_STATUSES,
  type CampaignStatus,
  GENDERS,
  MESSAGE_CHANNELS,
  type MessageChannel,
  SEGMENT_MAX_DAYS,
  TEMPLATE_BODY_MAX,
  TEMPLATE_SUBJECT_MAX,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { queryBoolean, trim, trimToNull } from '../../../common/validation/transforms.js';

/** SegmentRules (packages/shared/src/messaging.ts); cross-field rules are checked by the service. */
export class SegmentRulesDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  branchIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(SEGMENT_MAX_DAYS)
  lastVisitOlderThanDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(SEGMENT_MAX_DAYS)
  lastVisitWithinDays?: number;

  @IsOptional()
  @IsBoolean()
  neverVisited?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000)
  minVisits?: number;

  @ApiPropertyOptional({ example: '5000.00' })
  @IsOptional()
  @Matches(/^\d{1,12}(\.\d{1,2})?$/, { message: 'Enter an amount, e.g. 5000 or 5000.00' })
  minSpend?: string;

  @ApiPropertyOptional({ enum: GENDERS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(GENDERS, { each: true })
  genders?: (typeof GENDERS)[number][];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  birthdayMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(SEGMENT_MAX_DAYS)
  createdWithinDays?: number;

  @IsOptional()
  @IsBoolean()
  hasActiveMembership?: boolean;
}

export class CreateSegmentDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @ValidateNested()
  @Type(() => SegmentRulesDto)
  rules: SegmentRulesDto;
}

export class UpdateSegmentDto extends PartialType(CreateSegmentDto) {
  /** true archives (hides) the segment; campaigns that used it keep it. */
  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class PreviewSegmentDto {
  @ValidateNested()
  @Type(() => SegmentRulesDto)
  rules: SegmentRulesDto;

  /** Count who can receive marketing on this channel (consent and address). */
  @ApiPropertyOptional({ enum: MESSAGE_CHANNELS })
  @IsOptional()
  @IsIn(MESSAGE_CHANNELS)
  channel?: MessageChannel;
}

export class ListSegmentsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  includeArchived?: boolean;
}

export class CreateCampaignDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsUUID()
  segmentId: string;

  @IsIn(MESSAGE_CHANNELS)
  channel: MessageChannel;

  /** Email only. */
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(TEMPLATE_SUBJECT_MAX)
  subject?: string | null;

  /** May use {{customerName}}, {{firstName}} and {{businessName}}. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEMPLATE_BODY_MAX)
  body: string;
}

export class UpdateCampaignDto extends PartialType(CreateCampaignDto) {}

export class SendCampaignDto {
  /** Send at this time; omitted = now. */
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  scheduledAt?: string;
}

export class ListCampaignsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CAMPAIGN_STATUSES })
  @IsOptional()
  @IsIn(CAMPAIGN_STATUSES)
  status?: CampaignStatus;
}
