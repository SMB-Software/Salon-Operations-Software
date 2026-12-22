import { Inject, Injectable } from '@nestjs/common';
import {
  MESSAGE_CHANNELS,
  type MessageChannel,
  normaliseChannelOrder,
  type NotificationSettings,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { NotificationSetting, Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import type { UpdateNotificationSettingsDto } from './dto/notifications.dto.js';
import { MESSAGING_PROVIDERS, type MessagingProviders } from './providers/messaging-provider.js';

type Tx = Prisma.TransactionClient;

/** A business's settings with the code defaults filled in, plus what the platform offers. */
export interface EffectiveSettings extends NotificationSettings {
  /** Channels both enabled by the business and offered by the platform. */
  usable: ReadonlySet<MessageChannel>;
}

const DEFAULTS = {
  smsEnabled: true,
  whatsappEnabled: true,
  emailEnabled: true,
  channelOrder: ['WHATSAPP', 'SMS', 'EMAIL'] as MessageChannel[],
  confirmations: true,
  reschedules: true,
  cancellations: true,
  reminders: true,
  reminderHoursBefore: 24,
  expiryNotices: true,
  quietHoursStart: null as number | null,
  quietHoursEnd: null as number | null,
  updatedAt: null as Date | null,
};

/** Which messages a business sends, on which channels, when (notification_settings). */
@Injectable()
export class NotificationSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGING_PROVIDERS) private readonly providers: MessagingProviders,
  ) {}

  /** Channels the platform has a provider for. */
  available(): MessageChannel[] {
    return MESSAGE_CHANNELS.filter((c) => this.providers.has(c));
  }

  async effective(tx: Tx, tenantId: string): Promise<EffectiveSettings> {
    const row = await tx.notificationSetting.findUnique({ where: { tenantId } });
    return this.toEffective(row);
  }

  get(): Promise<NotificationSettings> {
    return this.prisma.withCurrentTenant(async (tx) =>
      strip(await this.effective(tx, RequestContext.requireTenantId())),
    );
  }

  update(dto: UpdateNotificationSettingsDto): Promise<NotificationSettings> {
    if ((dto.quietHoursStart === null) !== (dto.quietHoursEnd === null)) {
      throw businessRule('QUIET_HOURS', 'Give both ends of the quiet hours, or neither');
    }
    if ((dto.quietHoursStart === undefined) !== (dto.quietHoursEnd === undefined)) {
      throw businessRule('QUIET_HOURS', 'Give both ends of the quiet hours, or neither');
    }
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const before = await tx.notificationSetting.findUnique({ where: { tenantId } });
      const data = {
        ...(dto.channels
          ? {
              smsEnabled: dto.channels.SMS,
              whatsappEnabled: dto.channels.WHATSAPP,
              emailEnabled: dto.channels.EMAIL,
            }
          : {}),
        ...(dto.channelOrder ? { channelOrder: normaliseChannelOrder(dto.channelOrder) } : {}),
        ...pick(dto, [
          'confirmations',
          'reschedules',
          'cancellations',
          'reminders',
          'reminderHoursBefore',
          'expiryNotices',
          'quietHoursStart',
          'quietHoursEnd',
        ]),
        updatedById: RequestContext.requirePrincipal().userId,
      };
      const after = await tx.notificationSetting.upsert({
        where: { tenantId },
        create: { tenantId, ...data },
        update: data,
      });
      const {
        updatedById: _a,
        updatedAt: _b,
        createdAt: _c,
        ...beforeSnap
      } = before ?? {
        ...DEFAULTS,
        tenantId,
        updatedById: null,
        createdAt: null,
      };
      const { updatedById: _d, updatedAt: _e, createdAt: _f, ...afterSnap } = after;
      const diff = diffSnapshots(beforeSnap, afterSnap);
      if (diff) {
        await this.audit.record(tx, {
          action: 'notification-settings.updated',
          entityType: 'notification-settings',
          entityId: tenantId,
          ...diff,
        });
      }
      return strip(this.toEffective(after));
    });
  }

  private toEffective(row: NotificationSetting | null): EffectiveSettings {
    const s = row ?? DEFAULTS;
    const available = new Set(this.available());
    const channels: Record<MessageChannel, boolean> = {
      SMS: s.smsEnabled,
      WHATSAPP: s.whatsappEnabled,
      EMAIL: s.emailEnabled,
    };
    return {
      channels,
      channelOrder: normaliseChannelOrder(s.channelOrder),
      confirmations: s.confirmations,
      reschedules: s.reschedules,
      cancellations: s.cancellations,
      reminders: s.reminders,
      reminderHoursBefore: s.reminderHoursBefore,
      expiryNotices: s.expiryNotices,
      quietHoursStart: s.quietHoursStart,
      quietHoursEnd: s.quietHoursEnd,
      availableChannels: [...available],
      updatedAt: s.updatedAt?.toISOString() ?? null,
      usable: new Set(MESSAGE_CHANNELS.filter((c) => channels[c] && available.has(c))),
    };
  }
}

function strip({ usable: _usable, ...settings }: EffectiveSettings): NotificationSettings {
  return settings;
}

function pick<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Partial<T> {
  const out: Partial<T> = {};
  for (const key of keys) if (source[key] !== undefined) out[key] = source[key];
  return out;
}
