import { Injectable } from '@nestjs/common';
import {
  defaultTemplate,
  MESSAGE_CHANNELS,
  MESSAGE_EVENT_DEFINITIONS,
  MESSAGE_EVENTS,
  type MessageChannel,
  type MessageEvent,
  type NotificationTemplate,
  renderTemplate,
  resolveLocale,
  smsLength,
  type SmsLength,
  SUPPORTED_LOCALES,
  type SupportedLocale,
  type TemplateContent,
  type TemplateValues,
  unknownPlaceholders,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { ValidationFailedException } from '../../common/validation/validation.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { NotificationTemplate as TemplateRow, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { PreviewTemplateDto, UpdateTemplateDto } from './dto/notifications.dto.js';

type Tx = Prisma.TransactionClient;

/** Content to send, with the WhatsApp template name when the business set one. */
export interface ResolvedTemplate extends TemplateContent {
  whatsappTemplateName: string | null;
}

/** Values shown in previews. */
export const SAMPLE_VALUES: TemplateValues = {
  customerName: 'Nimali Perera',
  firstName: 'Nimali',
  businessName: 'Lotus Salon',
  branchName: 'Colombo 07',
  branchPhone: '+94 11 234 5678',
  date: 'Tue, 22 Dec 2026',
  time: '10:30 am',
  services: 'Haircut, Blow-dry',
  staff: 'Kamala',
  itemName: 'Bridal glow (5 sessions)',
};

export interface TemplatePreview {
  subject: string | null;
  body: string;
  /** SMS: how it is billed (null for email). */
  sms: SmsLength | null;
  unknownPlaceholders: string[];
}

/**
 * Message templates per event, channel and locale: the built-in text from
 * @salon/shared unless the business has its own (notification_templates).
 */
@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The template to use (in the caller's transaction). */
  async resolve(
    tx: Tx,
    tenantId: string,
    event: MessageEvent,
    channel: MessageChannel,
    locale: string,
  ): Promise<ResolvedTemplate> {
    const resolved = resolveLocale(locale);
    const own = await tx.notificationTemplate.findUnique({
      where: { tenantId_event_channel_locale: { tenantId, event, channel, locale: resolved } },
    });
    if (own) {
      return {
        subject: own.subject,
        body: own.body,
        whatsappTemplateName: own.whatsappTemplateName,
      };
    }
    return { ...defaultTemplate(event, channel, resolved), whatsappTemplateName: null };
  }

  /** Every event × channel for one locale (or all), effective content. */
  list(locale?: SupportedLocale): Promise<NotificationTemplate[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const rows = await tx.notificationTemplate.findMany({ where: { tenantId } });
      const own = new Map(rows.map((r) => [key(r.event, r.channel, r.locale), r]));
      const locales = locale ? [locale] : [...SUPPORTED_LOCALES];
      const out: NotificationTemplate[] = [];
      for (const event of MESSAGE_EVENTS) {
        for (const channel of MESSAGE_CHANNELS) {
          for (const l of locales) {
            out.push(toTemplate(event, channel, l, own.get(key(event, channel, l)) ?? null));
          }
        }
      }
      return out;
    });
  }

  update(
    event: MessageEvent,
    channel: MessageChannel,
    locale: SupportedLocale,
    dto: UpdateTemplateDto,
  ): Promise<NotificationTemplate> {
    this.validate(event, channel, dto.subject ?? null, dto.body);
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const where = { tenantId_event_channel_locale: { tenantId, event, channel, locale } };
      const before = await tx.notificationTemplate.findUnique({ where });
      const data = {
        subject: channel === 'EMAIL' ? dto.subject! : null,
        body: dto.body,
        whatsappTemplateName: channel === 'WHATSAPP' ? (dto.whatsappTemplateName ?? null) : null,
        updatedById: RequestContext.requirePrincipal().userId,
      };
      const row = await tx.notificationTemplate.upsert({
        where,
        create: { tenantId, event, channel, locale, ...data },
        update: data,
      });
      await this.audit.record(tx, {
        action: 'notification-template.updated',
        entityType: 'notification-template',
        entityId: row.id,
        before: before ? { subject: before.subject, body: before.body } : null,
        after: { event, channel, locale, subject: row.subject, body: row.body },
      });
      return toTemplate(event, channel, locale, row);
    });
  }

  /** Back to the built-in text. */
  reset(
    event: MessageEvent,
    channel: MessageChannel,
    locale: SupportedLocale,
  ): Promise<NotificationTemplate> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const removed = await tx.notificationTemplate.deleteMany({
        where: { tenantId, event, channel, locale },
      });
      if (removed.count) {
        await this.audit.record(tx, {
          action: 'notification-template.reset',
          entityType: 'notification-template',
          metadata: { event, channel, locale },
        });
      }
      return toTemplate(event, channel, locale, null);
    });
  }

  preview(dto: PreviewTemplateDto): TemplatePreview {
    const allowed = MESSAGE_EVENT_DEFINITIONS[dto.event].variables;
    const subject =
      dto.channel === 'EMAIL' && dto.subject ? renderTemplate(dto.subject, SAMPLE_VALUES) : null;
    const body = renderTemplate(dto.body, SAMPLE_VALUES);
    return {
      subject,
      body,
      sms: dto.channel === 'EMAIL' ? null : smsLength(body),
      unknownPlaceholders: unknownPlaceholders(`${dto.subject ?? ''} ${dto.body}`, allowed),
    };
  }

  private validate(
    event: MessageEvent,
    channel: MessageChannel,
    subject: string | null,
    body: string,
  ): void {
    const allowed = MESSAGE_EVENT_DEFINITIONS[event].variables;
    const errors: Record<string, string[]> = {};
    const badBody = unknownPlaceholders(body, allowed);
    if (badBody.length) {
      errors.body = [`Unknown placeholders: ${badBody.map((p) => `{{${p}}}`).join(', ')}`];
    }
    if (channel === 'EMAIL') {
      if (!subject) errors.subject = ['Emails need a subject'];
      else {
        const badSubject = unknownPlaceholders(subject, allowed);
        if (badSubject.length) {
          errors.subject = [
            `Unknown placeholders: ${badSubject.map((p) => `{{${p}}}`).join(', ')}`,
          ];
        }
      }
    }
    if (Object.keys(errors).length) throw new ValidationFailedException(errors);
  }
}

const key = (event: string, channel: string, locale: string) => `${event}|${channel}|${locale}`;

function toTemplate(
  event: MessageEvent,
  channel: MessageChannel,
  locale: SupportedLocale,
  row: TemplateRow | null,
): NotificationTemplate {
  const content = row
    ? { subject: row.subject, body: row.body }
    : defaultTemplate(event, channel, locale);
  return {
    event,
    channel,
    locale,
    subject: content.subject,
    body: content.body,
    customised: Boolean(row),
    whatsappTemplateName: row?.whatsappTemplateName ?? null,
    variables: [...MESSAGE_EVENT_DEFINITIONS[event].variables],
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}
