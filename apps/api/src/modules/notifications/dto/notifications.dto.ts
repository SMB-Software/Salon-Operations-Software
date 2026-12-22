import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  MESSAGE_CHANNELS,
  MESSAGE_EVENTS,
  MESSAGE_PURPOSES,
  type MessageChannel,
  type MessageEvent,
  type MessagePurpose,
  NOTIFICATION_STATUSES,
  type NotificationStatus,
  REMINDER_HOURS_OPTIONS,
  SUPPORTED_LOCALES,
  type SupportedLocale,
  TEMPLATE_BODY_MAX,
  TEMPLATE_SUBJECT_MAX,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CursorQueryDto } from '../../../common/dto/cursor-pagination.dto.js';
import { trim, trimToNull } from '../../../common/validation/transforms.js';

export class ChannelSwitchesDto {
  @IsBoolean()
  SMS: boolean;

  @IsBoolean()
  WHATSAPP: boolean;

  @IsBoolean()
  EMAIL: boolean;
}

/** PUT /notification-settings: every field optional; omitted = unchanged. */
export class UpdateNotificationSettingsDto {
  @ApiPropertyOptional({ type: ChannelSwitchesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChannelSwitchesDto)
  channels?: ChannelSwitchesDto;

  /** Order to try channels in, e.g. ["WHATSAPP", "SMS", "EMAIL"]. */
  @ApiPropertyOptional({ enum: MESSAGE_CHANNELS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsIn(MESSAGE_CHANNELS, { each: true })
  channelOrder?: MessageChannel[];

  @IsOptional()
  @IsBoolean()
  confirmations?: boolean;

  @IsOptional()
  @IsBoolean()
  reschedules?: boolean;

  @IsOptional()
  @IsBoolean()
  cancellations?: boolean;

  @IsOptional()
  @IsBoolean()
  reminders?: boolean;

  @ApiPropertyOptional({ enum: REMINDER_HOURS_OPTIONS })
  @IsOptional()
  @IsIn(REMINDER_HOURS_OPTIONS)
  reminderHoursBefore?: number;

  @IsOptional()
  @IsBoolean()
  expiryNotices?: boolean;

  /** Minutes after local midnight (0–1439); null with quietHoursEnd null = none. */
  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 1439 })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(1439)
  quietHoursStart?: number | null;

  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 1439 })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(1439)
  quietHoursEnd?: number | null;
}

export class TemplateParamsDto {
  @IsIn(MESSAGE_EVENTS)
  event: MessageEvent;

  @IsIn(MESSAGE_CHANNELS)
  channel: MessageChannel;

  @IsIn(SUPPORTED_LOCALES)
  locale: SupportedLocale;
}

export class ListTemplatesQuery {
  @ApiPropertyOptional({ enum: SUPPORTED_LOCALES })
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: SupportedLocale;
}

/** The business's own wording. Email needs a subject; SMS and WhatsApp have none. */
export class UpdateTemplateDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(TEMPLATE_SUBJECT_MAX)
  subject?: string | null;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEMPLATE_BODY_MAX)
  body: string;

  /** WhatsApp: name of the template Meta approved for this business. */
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @Matches(/^[a-z0-9_]{1,100}$/, {
    message: 'WhatsApp template names are lowercase letters, digits and underscores',
  })
  whatsappTemplateName?: string | null;
}

/** POST /notification-templates/preview: renders text with sample values. */
export class PreviewTemplateDto extends TemplateParamsDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(TEMPLATE_SUBJECT_MAX)
  subject?: string | null;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEMPLATE_BODY_MAX)
  body: string;
}

export class ListNotificationsQuery extends CursorQueryDto {
  @ApiPropertyOptional({ enum: NOTIFICATION_STATUSES })
  @IsOptional()
  @IsIn(NOTIFICATION_STATUSES)
  status?: NotificationStatus;

  @ApiPropertyOptional({ enum: MESSAGE_CHANNELS })
  @IsOptional()
  @IsIn(MESSAGE_CHANNELS)
  channel?: MessageChannel;

  @ApiPropertyOptional({ enum: MESSAGE_PURPOSES })
  @IsOptional()
  @IsIn(MESSAGE_PURPOSES)
  purpose?: MessagePurpose;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  appointmentId?: string;

  @IsOptional()
  @IsUUID()
  campaignId?: string;
}

export class InboxQuery {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  unreadOnly?: boolean;
}

export class UnsubscribeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  token: string;
}

/**
 * The SMS gateway's callbacks (a provider-neutral shape; map your gateway's
 * fields to it). `reply`: a client texted back. `receipt`: a delivery report.
 */
export class SmsWebhookDto {
  @IsIn(['reply', 'receipt'])
  type: 'reply' | 'receipt';

  /** reply: the client's number (any common format). */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  from?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  text?: string;

  /** receipt: the gateway's message id, or our notification id as client reference. */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  messageId?: string;

  @IsOptional()
  @IsIn(['DELIVERED', 'FAILED'])
  status?: 'DELIVERED' | 'FAILED';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  error?: string;
}
