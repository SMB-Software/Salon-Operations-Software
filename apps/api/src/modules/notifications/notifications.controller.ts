import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  type RawBodyRequest,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  Notification,
  NotificationSettings,
  NotificationTemplate,
  StaffInbox,
} from '@salon/shared';
import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';
import type { Request } from 'express';
import { CursorPaginatedResult } from '../../common/dto/cursor-pagination.dto.js';
import { Authenticated } from '../auth/decorators/authenticated.decorator.js';
import { Public } from '../auth/decorators/public.decorator.js';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import {
  InboxQuery,
  ListNotificationsQuery,
  ListTemplatesQuery,
  PreviewTemplateDto,
  SmsWebhookDto,
  TemplateParamsDto,
  UnsubscribeDto,
  UpdateNotificationSettingsDto,
  UpdateTemplateDto,
} from './dto/notifications.dto.js';
import { MessagingWebhooksService, type WebhookResult } from './messaging-webhooks.service.js';
import { NotificationSettingsService } from './notification-settings.service.js';
import { NotificationsService } from './notifications.service.js';
import { StaffNotificationsService } from './staff-notifications.service.js';
import { type TemplatePreview, TemplatesService } from './templates.service.js';

class MarkReadDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  ids: string[];
}

@ApiTags('Notifications')
@ApiBearerAuth('access-token')
@Controller()
export class NotificationsController {
  constructor(
    private readonly settings: NotificationSettingsService,
    private readonly templates: TemplatesService,
    private readonly notifications: NotificationsService,
    private readonly inbox: StaffNotificationsService,
  ) {}

  @Get('notification-settings')
  @RequireAnyPermission('notifications.manage', 'notifications.view', 'settings.view')
  @ApiOperation({ summary: 'Which client messages the business sends, on which channels, when' })
  getSettings(): Promise<NotificationSettings> {
    return this.settings.get();
  }

  @Put('notification-settings')
  @RequirePermissions('notifications.manage')
  updateSettings(@Body() dto: UpdateNotificationSettingsDto): Promise<NotificationSettings> {
    return this.settings.update(dto);
  }

  @Get('notification-templates')
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'Message templates per event, channel and locale (built-in or own)' })
  listTemplates(@Query() query: ListTemplatesQuery): Promise<NotificationTemplate[]> {
    return this.templates.list(query.locale);
  }

  @Post('notification-templates/preview')
  @HttpCode(200)
  @RequirePermissions('notifications.manage')
  @ApiOperation({
    summary: 'Render a template with sample values (SMS parts, unknown placeholders)',
  })
  preview(@Body() dto: PreviewTemplateDto): TemplatePreview {
    return this.templates.preview(dto);
  }

  @Put('notification-templates/:event/:channel/:locale')
  @RequirePermissions('notifications.manage')
  updateTemplate(
    @Param() params: TemplateParamsDto,
    @Body() dto: UpdateTemplateDto,
  ): Promise<NotificationTemplate> {
    return this.templates.update(params.event, params.channel, params.locale, dto);
  }

  @Delete('notification-templates/:event/:channel/:locale')
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'Go back to the built-in template' })
  resetTemplate(@Param() params: TemplateParamsDto): Promise<NotificationTemplate> {
    return this.templates.reset(params.event, params.channel, params.locale);
  }

  @Get('notifications')
  @RequirePermissions('notifications.view')
  @ApiOperation({ summary: 'Messages to clients, newest first, with their status' })
  list(@Query() query: ListNotificationsQuery): Promise<CursorPaginatedResult<Notification>> {
    return this.notifications.list(query);
  }

  @Get('notifications/:id')
  @RequirePermissions('notifications.view')
  @ApiOperation({ summary: 'One message with its attempts and delivery receipts' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<Notification> {
    return this.notifications.get(id);
  }

  @Post('notifications/:id/retry')
  @HttpCode(200)
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'Send a failed message again' })
  retry(@Param('id', ParseUUIDPipe) id: string): Promise<Notification> {
    return this.notifications.retry(id);
  }

  @Get('inbox')
  @Authenticated()
  @ApiOperation({ summary: 'Your in-app notifications in the active business' })
  myInbox(@Query() query: InboxQuery): Promise<StaffInbox> {
    return this.inbox.inbox(query.unreadOnly);
  }

  @Post('inbox/read')
  @HttpCode(200)
  @Authenticated()
  markRead(@Body() dto: MarkReadDto): Promise<{ unread: number }> {
    return this.inbox.markRead(dto.ids);
  }

  @Post('inbox/read-all')
  @HttpCode(200)
  @Authenticated()
  markAllRead(): Promise<{ unread: number }> {
    return this.inbox.markRead('all');
  }
}

/**
 * Public endpoints of messaging: provider webhooks (authenticated by
 * signature or shared secret) and the unsubscribe link.
 */
@ApiTags('Notifications')
@Controller()
export class MessagingPublicController {
  constructor(private readonly webhooks: MessagingWebhooksService) {}

  @Public()
  @Get('webhooks/whatsapp')
  @ApiExcludeEndpoint()
  verify(
    @Query('hub.mode') mode?: string,
    @Query('hub.verify_token') token?: string,
    @Query('hub.challenge') challenge?: string,
  ): StreamableFile {
    const echo = this.webhooks.verifyWhatsAppSubscription(mode, token, challenge);
    return new StreamableFile(Buffer.from(echo), { type: 'text/plain' });
  }

  @Public()
  @Post('webhooks/whatsapp')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  whatsapp(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature?: string,
  ): Promise<WebhookResult> {
    return this.webhooks.whatsapp(req.rawBody, signature, req.body as object);
  }

  @Public()
  @Post('webhooks/sms')
  @HttpCode(200)
  @ApiOperation({ summary: 'SMS gateway callbacks: replies (STOP) and delivery receipts' })
  sms(
    @Headers('x-webhook-secret') secret: string | undefined,
    @Body() dto: SmsWebhookDto,
  ): Promise<WebhookResult> {
    return this.webhooks.sms(secret, dto);
  }

  @Public()
  @Post('messaging/unsubscribe')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Stop marketing messages (the link in marketing emails)' })
  unsubscribe(@Body() dto: UnsubscribeDto): Promise<{ channel: string }> {
    return this.webhooks.unsubscribe(dto.token);
  }
}
