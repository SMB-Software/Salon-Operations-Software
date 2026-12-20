import { Injectable, NotFoundException } from '@nestjs/common';
import type { BusinessSettings, TenantProfile } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { BusinessSetting, Prisma, Tenant } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import type { UpdateBusinessSettingsDto, UpdateTenantProfileDto } from './dto/tenant.dto.js';
import { toBusinessSettings, toTenantProfile } from './tenants.mapper.js';

/** The active business's profile and business-wide settings. */
@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  getProfile(): Promise<TenantProfile> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: RequestContext.requireTenantId() },
      });
      if (!tenant) throw new NotFoundException('Business not found');
      return toTenantProfile(tenant);
    });
  }

  updateProfile(dto: UpdateTenantProfileDto): Promise<TenantProfile> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const id = RequestContext.requireTenantId();
      const before = await tx.tenant.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Business not found');
      const updated = await tx.tenant.update({ where: { id }, data: dto });
      const diff = diffSnapshots(before, { ...dto });
      if (diff) {
        await this.audit.record(tx, {
          action: 'tenant.updated',
          entityType: 'tenant',
          entityId: id,
          ...diff,
        });
      }
      return toTenantProfile(updated);
    });
  }

  /** The business's currency (ISO 4217), for reports. */
  async currencyCode(tx: Prisma.TransactionClient): Promise<string> {
    const tenant = await tx.tenant.findUnique({
      where: { id: RequestContext.requireTenantId() },
      select: { currencyCode: true },
    });
    if (!tenant) throw new NotFoundException('Business not found');
    return tenant.currencyCode;
  }

  /** The business's timezone (IANA), for "today" in modules without a branch (Phase 5). */
  async timezone(tx: Prisma.TransactionClient): Promise<string> {
    const tenant = await tx.tenant.findUnique({
      where: { id: RequestContext.requireTenantId() },
      select: { timezone: true },
    });
    if (!tenant) throw new NotFoundException('Business not found');
    return tenant.timezone;
  }

  /**
   * The active business and its settings inside the caller's transaction, for
   * other modules (checkout pricing, receipts). Creates missing settings the
   * same way getSettings() does.
   */
  async forDocuments(
    tx: Prisma.TransactionClient,
  ): Promise<{ tenant: Tenant; settings: BusinessSetting }> {
    const tenantId = RequestContext.requireTenantId();
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Business not found');
    const settings = await tx.businessSetting.upsert({
      where: { tenantId },
      create: { tenantId },
      update: {},
    });
    return { tenant, settings };
  }

  getSettings(): Promise<BusinessSettings> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      // Onboarding creates the row; upsert covers tenants created before Phase 1.
      const settings = await tx.businessSetting.upsert({
        where: { tenantId },
        create: { tenantId },
        update: {},
      });
      return toBusinessSettings(settings);
    });
  }

  updateSettings(dto: UpdateBusinessSettingsDto): Promise<BusinessSettings> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const updatedById = RequestContext.requirePrincipal().userId;
      const before = await tx.businessSetting.findUnique({ where: { tenantId } });
      const after = await tx.businessSetting.upsert({
        where: { tenantId },
        create: { tenantId, ...dto, updatedById },
        update: { ...dto, updatedById },
      });
      const diff = diffSnapshots(before ?? {}, { ...dto });
      if (diff) {
        await this.audit.record(tx, {
          action: 'settings.updated',
          entityType: 'business-settings',
          entityId: tenantId,
          ...diff,
        });
      }
      return toBusinessSettings(after);
    });
  }
}
