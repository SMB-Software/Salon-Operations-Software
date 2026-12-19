import { Injectable, NotFoundException } from '@nestjs/common';
import type { BusinessSettings, TenantProfile } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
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
