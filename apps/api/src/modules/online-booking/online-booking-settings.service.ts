import { Inject, Injectable } from '@nestjs/common';
import { type DepositMode, type OnlineBookingSettings, toCents } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { OnlineBookingSetting, Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { SalesSettingsService } from '../sales/sales-settings.service.js';
import type { UpdateOnlineBookingSettingsDto } from './dto/online-booking.dto.js';
import { PAYMENT_GATEWAY, type PaymentGateway } from './payments/payment-gateway.js';

type Tx = Prisma.TransactionClient;

/** The rules of a business that never saved any (online booking off). */
export type EffectiveSettings = Omit<OnlineBookingSetting, 'createdAt' | 'updatedAt'> & {
  updatedAt: Date | null;
};

const DEFAULTS = {
  enabled: false,
  leadTimeMinutes: 120,
  horizonDays: 60,
  cancellationHours: 24,
  allowStaffChoice: true,
  depositMode: 'NONE' as DepositMode,
  depositValue: null,
  depositHoldMinutes: 30,
  welcomeMessage: null,
  policy: null,
  updatedById: null,
  updatedAt: null,
};

/** The till's payment method for deposits paid online (ADR-018 system method). */
export const DEPOSIT_METHOD_NAME = 'Online deposit';

/**
 * Online booking's rules for a business (BR-OB1): whether the public page
 * takes bookings, which services it offers, the booking window, the
 * cancellation policy and the deposit.
 */
@Injectable()
export class OnlineBookingSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly salesSettings: SalesSettingsService,
    private readonly config: AppConfigService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  /** Whether deposits can be taken at all (a payment provider is configured). */
  get paymentsAvailable(): boolean {
    return this.gateway.name !== 'none';
  }

  bookingUrl(slug: string): string {
    return `${this.config.get('WEB_APP_URL').replace(/\/$/, '')}/book/${slug}`;
  }

  async effective(tx: Tx, tenantId: string): Promise<EffectiveSettings> {
    const row = await tx.onlineBookingSetting.findUnique({ where: { tenantId } });
    return row ?? { tenantId, ...DEFAULTS };
  }

  /** Ids of the services offered online. */
  async serviceIds(tx: Tx, tenantId: string): Promise<string[]> {
    const rows = await tx.onlineBookingService.findMany({
      where: { tenantId, service: { deletedAt: null } },
      select: { serviceId: true },
    });
    return rows.map((r) => r.serviceId);
  }

  get(): Promise<OnlineBookingSettings> {
    return this.prisma.withCurrentTenant((tx) => this.view(tx));
  }

  update(dto: UpdateOnlineBookingSettingsDto): Promise<OnlineBookingSettings> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const current = await this.effective(tx, tenantId);
      const depositMode = dto.depositMode ?? current.depositMode;
      const depositValue =
        depositMode === 'NONE'
          ? null
          : dto.depositValue !== undefined
            ? dto.depositValue
            : (current.depositValue?.toString() ?? null);
      assertDeposit(depositMode, depositValue);
      if (depositMode !== 'NONE' && !this.paymentsAvailable) {
        throw businessRule(
          'PAYMENTS_NOT_CONFIGURED',
          'Deposits need an online payment provider, and none is set up for this installation',
        );
      }

      const data = {
        enabled: dto.enabled,
        leadTimeMinutes: dto.leadTimeMinutes,
        horizonDays: dto.horizonDays,
        cancellationHours: dto.cancellationHours,
        allowStaffChoice: dto.allowStaffChoice,
        depositMode,
        depositValue,
        depositHoldMinutes: dto.depositHoldMinutes,
        welcomeMessage: dto.welcomeMessage,
        policy: dto.policy,
        updatedById: RequestContext.actor().userId,
      };
      await tx.onlineBookingSetting.upsert({
        where: { tenantId },
        create: { tenantId, ...stripUndefined(data) },
        update: stripUndefined(data),
      });

      let servicesChange: { before: string[]; after: string[] } | null = null;
      if (dto.serviceIds) {
        const wanted = [...new Set(dto.serviceIds)];
        const found = await tx.service.count({
          where: { tenantId, id: { in: wanted }, deletedAt: null },
        });
        if (found !== wanted.length) {
          throw businessRule('UNKNOWN_SERVICE', 'One or more services do not exist');
        }
        const before = (await this.serviceIds(tx, tenantId)).sort();
        await tx.onlineBookingService.deleteMany({ where: { tenantId } });
        if (wanted.length) {
          await tx.onlineBookingService.createMany({
            data: wanted.map((serviceId) => ({ tenantId, serviceId })),
          });
        }
        const after = [...wanted].sort();
        if (JSON.stringify(before) !== JSON.stringify(after)) servicesChange = { before, after };
      }

      // Deposits paid online are taken at the till as their own payment method.
      // It stays once created: deposits already paid must remain usable.
      if (depositMode !== 'NONE') {
        await this.salesSettings.setSystemMethod(tx, 'ONLINE_DEPOSIT', DEPOSIT_METHOD_NAME, true);
      }

      const { updatedById: _a, updatedAt: _b, tenantId: _c, ...before } = current;
      const diff = diffSnapshots(before, { ...stripUndefined(data), updatedById: undefined });
      if (diff || servicesChange) {
        await this.audit.record(tx, {
          action: 'online-booking.settings-updated',
          entityType: 'online_booking_settings',
          entityId: tenantId,
          before: {
            ...diff?.before,
            ...(servicesChange ? { serviceIds: servicesChange.before } : {}),
          },
          after: {
            ...diff?.after,
            ...(servicesChange ? { serviceIds: servicesChange.after } : {}),
          },
        });
      }
      return this.view(tx);
    });
  }

  private async view(tx: Tx): Promise<OnlineBookingSettings> {
    const tenantId = RequestContext.requireTenantId();
    const settings = await this.effective(tx, tenantId);
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { slug: true },
    });
    return {
      enabled: settings.enabled,
      leadTimeMinutes: settings.leadTimeMinutes,
      horizonDays: settings.horizonDays,
      cancellationHours: settings.cancellationHours,
      allowStaffChoice: settings.allowStaffChoice,
      depositMode: settings.depositMode,
      depositValue: depositValueString(settings),
      depositHoldMinutes: settings.depositHoldMinutes,
      welcomeMessage: settings.welcomeMessage,
      policy: settings.policy,
      serviceIds: await this.serviceIds(tx, tenantId),
      bookingUrl: this.bookingUrl(tenant.slug),
      paymentsAvailable: this.paymentsAvailable,
      updatedAt: settings.updatedAt?.toISOString() ?? null,
    };
  }
}

/** The deposit value as shown: a money amount for FIXED, a rate for PERCENT. */
export function depositValueString(settings: {
  depositMode: DepositMode;
  depositValue: Prisma.Decimal | string | null;
}): string | null {
  if (settings.depositMode === 'NONE' || settings.depositValue === null) return null;
  const value = settings.depositValue.toString();
  return settings.depositMode === 'FIXED' ? Number(value).toFixed(2) : String(Number(value));
}

function assertDeposit(mode: DepositMode, value: string | null): void {
  if (mode === 'NONE') return;
  if (value === null) {
    throw businessRule('DEPOSIT_VALUE_REQUIRED', 'Enter the deposit amount or percentage');
  }
  if (mode === 'FIXED') {
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(value) || toCents(value) <= 0n) {
      throw businessRule('INVALID_DEPOSIT', 'The deposit must be a positive amount');
    }
    return;
  }
  const percent = Number(value);
  if (!(percent > 0 && percent <= 100)) {
    throw businessRule(
      'INVALID_DEPOSIT',
      'The deposit percentage must be more than 0 and at most 100',
    );
  }
}

function stripUndefined<T extends Record<string, unknown>>(
  value: T,
): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}
