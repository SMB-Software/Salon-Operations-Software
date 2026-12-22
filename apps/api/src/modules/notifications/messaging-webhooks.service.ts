import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import {
  advancesStatus,
  isOptOutReply,
  type MessageChannel,
  normalizePhone,
  type NotificationStatus,
} from '@salon/shared';
import { AppConfigService } from '../../config/app-config.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CustomersService } from '../customers/customers.service.js';
import type { SmsWebhookDto } from './dto/notifications.dto.js';
import { type MessageRef, NotificationsCrossTenant } from './notifications.cross-tenant.js';
import { secretMatches, verifyMetaSignature } from './providers/messaging-provider.js';
import { UnsubscribeLinks } from './unsubscribe-links.js';

/** The parts of a WhatsApp webhook call we read. */
interface WhatsAppWebhook {
  entry?: {
    changes?: {
      value?: {
        statuses?: {
          id?: string;
          status?: string;
          biz_opaque_callback_data?: string;
          errors?: { code?: number; title?: string; message?: string }[];
        }[];
        messages?: {
          from?: string;
          type?: string;
          text?: { body?: string };
          button?: { text?: string };
        }[];
      };
    }[];
  }[];
}

const WHATSAPP_STATUS: Record<string, NotificationStatus> = {
  sent: 'SENT',
  delivered: 'DELIVERED',
  read: 'READ',
  failed: 'FAILED',
};

export interface WebhookResult {
  receipts: number;
  optOuts: number;
}

/**
 * What providers tell us after sending (delivery tracking) and what clients
 * reply (opt-out). Webhook calls are authenticated by the provider's
 * signature or shared secret, never trusted for anything but receipts and
 * withdrawing consent (a forged STOP could only ever stop marketing).
 */
@Injectable()
export class MessagingWebhooksService {
  private readonly logger = new Logger('Webhooks');

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly customers: CustomersService,
    private readonly crossTenant: NotificationsCrossTenant,
    private readonly unsubscribeLinks: UnsubscribeLinks,
  ) {}

  /** Meta's subscription check: echo the challenge if the token matches. */
  verifyWhatsAppSubscription(mode?: string, token?: string, challenge?: string): string {
    const expected = this.config.get('WHATSAPP_VERIFY_TOKEN');
    if (mode !== 'subscribe' || !expected || !secretMatches(token, expected) || !challenge) {
      throw new ForbiddenException('Verification failed');
    }
    return challenge;
  }

  async whatsapp(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    body: WhatsAppWebhook,
  ): Promise<WebhookResult> {
    const secret = this.config.get('WHATSAPP_APP_SECRET');
    if (!secret || !verifyMetaSignature(rawBody, signature, secret)) {
      throw new UnauthorizedException('Invalid signature');
    }
    const result: WebhookResult = { receipts: 0, optOuts: 0 };
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const s of change.value?.statuses ?? []) {
          const status = s.status ? WHATSAPP_STATUS[s.status] : undefined;
          if (!status || !s.id) continue;
          const ref =
            (s.biz_opaque_callback_data
              ? await this.crossTenant.findByReference(s.biz_opaque_callback_data)
              : null) ?? (await this.crossTenant.findByReference(s.id, 'whatsapp-cloud'));
          if (!ref) continue;
          const error = s.errors?.[0];
          await this.receipt(
            ref,
            status,
            'whatsapp-cloud',
            s.id,
            error ? `[${error.code ?? ''}] ${error.title ?? error.message ?? ''}`.trim() : null,
          );
          result.receipts++;
        }
        for (const m of change.value?.messages ?? []) {
          const text = m.text?.body ?? m.button?.text ?? '';
          if (!m.from || !isOptOutReply(text)) continue;
          result.optOuts += await this.optOut(`+${m.from.replace(/\D/g, '')}`, 'WHATSAPP');
        }
      }
    }
    return result;
  }

  async sms(secret: string | undefined, dto: SmsWebhookDto): Promise<WebhookResult> {
    const expected = this.config.get('SMS_WEBHOOK_SECRET');
    if (!expected || !secretMatches(secret, expected)) {
      throw new UnauthorizedException('Invalid webhook secret');
    }
    if (dto.type === 'receipt') {
      if (!dto.messageId || !dto.status) {
        throw new BadRequestException('A receipt needs messageId and status');
      }
      const ref = await this.crossTenant.findByReference(dto.messageId, 'notifylk');
      if (!ref) return { receipts: 0, optOuts: 0 };
      await this.receipt(ref, dto.status, 'sms-gateway', dto.messageId, dto.error ?? null);
      return { receipts: 1, optOuts: 0 };
    }
    if (!dto.from || !isOptOutReply(dto.text ?? '')) return { receipts: 0, optOuts: 0 };
    const phone = normalizePhone(dto.from, this.config.get('PLATFORM_DEFAULT_COUNTRY'));
    if (!phone) return { receipts: 0, optOuts: 0 };
    return { receipts: 0, optOuts: await this.optOut(phone, 'SMS') };
  }

  /** The unsubscribe link of a marketing email. Idempotent. */
  async unsubscribe(token: string): Promise<{ channel: MessageChannel }> {
    const target = this.unsubscribeLinks.verify(token);
    if (!target) throw new BadRequestException('This unsubscribe link is not valid');
    await this.prisma.withTenant(target.tenantId, (tx) =>
      this.customers.withdrawMarketingConsent(
        tx,
        target.tenantId,
        target.customerId,
        target.channel,
        'unsubscribe-link',
      ),
    );
    return { channel: target.channel };
  }

  // ---------------------------------------------------------------------------

  /** Records a provider receipt; the status only ever moves forward. */
  private async receipt(
    ref: MessageRef,
    status: NotificationStatus,
    provider: string,
    providerMessageId: string,
    error: string | null,
  ): Promise<void> {
    await this.prisma.withTenant(ref.tenantId, async (tx) => {
      const row = await tx.notification.findFirst({
        where: { tenantId: ref.tenantId, id: ref.id },
      });
      if (!row) return;
      await tx.messageDelivery.create({
        data: {
          tenantId: ref.tenantId,
          notificationId: row.id,
          kind: 'RECEIPT',
          status,
          provider,
          providerMessageId,
          error: error?.slice(0, 500) ?? null,
        },
      });
      if (!advancesStatus(row.status, status)) return;
      const now = new Date();
      await tx.notification.update({
        where: { id: row.id },
        data: {
          status,
          ...(status === 'SENT' && !row.sentAt ? { sentAt: now } : {}),
          ...(status === 'DELIVERED' ? { deliveredAt: now } : {}),
          ...(status === 'READ' ? { readAt: now, deliveredAt: row.deliveredAt ?? now } : {}),
          ...(status === 'FAILED'
            ? {
                failedAt: now,
                sendingSince: null,
                lastError: error?.slice(0, 500) ?? 'Not delivered',
              }
            : {}),
        },
      });
    });
  }

  /** A STOP reply: marketing consent off for the clients messaged at that number. */
  private async optOut(phone: string, channel: MessageChannel): Promise<number> {
    let changed = 0;
    for (const { tenantId, customerId } of await this.crossTenant.marketingRecipients(
      phone,
      channel,
    )) {
      const done = await this.prisma.withTenant(tenantId, (tx) =>
        this.customers.withdrawMarketingConsent(tx, tenantId, customerId, channel, 'reply'),
      );
      if (done) changed++;
    }
    if (changed)
      this.logger.log(`STOP reply on ${channel}: marketing consent withdrawn (${changed})`);
    return changed;
  }
}
