import { Injectable, NotFoundException } from '@nestjs/common';
import type { BranchOption } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import { type Branch, type BranchSetting, Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { type AuditActor, AuditService } from '../audit/audit.service.js';
import type {
  BranchResponseDto,
  BranchSettingsResponseDto,
  CreateBranchDto,
  ListBranchesQuery,
  UpdateBranchDto,
  UpdateBranchSettingsDto,
} from './dto/branch.dto.js';

type Tx = Prisma.TransactionClient;

/**
 * Branches (locations) of the active business, and their setting overrides.
 *
 * Rules: codes are unique per business and never reused (the unique index
 * includes deleted branches); the last active branch can't be deactivated;
 * only inactive branches can be deleted (soft delete); users with branch
 * restrictions only see and change their branches.
 */
@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(query: ListBranchesQuery): Promise<PaginatedResult<BranchResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      const where: Prisma.BranchWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        deletedAt: null,
        ...(allowed ? { id: { in: [...allowed] } } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? {
              OR: [
                { name: { contains: query.search, mode: 'insensitive' } },
                { code: { contains: query.search, mode: 'insensitive' } },
                { city: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      // One transaction = one connection: run the queries one after another.
      const rows = await tx.branch.findMany({
        where,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.branch.count({ where });
      return PaginatedResult.of(rows.map(toBranchDto), total, query);
    });
  }

  get(id: string): Promise<BranchResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toBranchDto(await this.find(tx, id)));
  }

  create(dto: CreateBranchDto): Promise<BranchResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) =>
      toBranchDto(await this.insert(tx, RequestContext.requireTenantId(), dto)),
    );
  }

  /**
   * Creates a business's first branch inside the onboarding transaction
   * (system connection: the tenant was created moments ago in the same tx).
   */
  createInitial(
    tx: Tx,
    tenantId: string,
    dto: CreateBranchDto,
    actor: AuditActor,
  ): Promise<Branch> {
    return this.insert(tx, tenantId, dto, actor);
  }

  update(id: string, dto: UpdateBranchDto): Promise<BranchResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.find(tx, id);
      RequestContext.assertBranchAccess(id);
      const updated = await tx.branch.update({ where: { id }, data: dto });
      const diff = diffSnapshots(branch, { ...dto });
      if (diff) {
        await this.audit.record(tx, {
          action: 'branch.updated',
          entityType: 'branch',
          entityId: id,
          ...diff,
        });
      }
      return toBranchDto(updated);
    });
  }

  deactivate(id: string): Promise<BranchResponseDto> {
    return this.setStatus(id, 'INACTIVE');
  }

  activate(id: string): Promise<BranchResponseDto> {
    return this.setStatus(id, 'ACTIVE');
  }

  /** Soft delete. The branch must be inactive; its code stays reserved. */
  remove(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.find(tx, id);
      RequestContext.assertBranchAccess(id);
      if (branch.status === 'ACTIVE') {
        throw businessRule('BRANCH_ACTIVE', 'Deactivate the branch before deleting it');
      }
      await tx.branch.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, {
        action: 'branch.deleted',
        entityType: 'branch',
        entityId: id,
        before: { name: branch.name, code: branch.code },
      });
    });
  }

  getSettings(id: string): Promise<BranchSettingsResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.find(tx, id);
      const settings = await tx.branchSetting.findUnique({
        where: { tenantId_branchId: { tenantId: RequestContext.requireTenantId(), branchId: id } },
      });
      return toBranchSettingsDto(id, settings);
    });
  }

  updateSettings(id: string, dto: UpdateBranchSettingsDto): Promise<BranchSettingsResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      await this.find(tx, id);
      RequestContext.assertBranchAccess(id);
      const key = { tenantId_branchId: { tenantId, branchId: id } };
      const before = await tx.branchSetting.findUnique({ where: key });
      const updatedById = RequestContext.requirePrincipal().userId;
      const after = await tx.branchSetting.upsert({
        where: key,
        create: { tenantId, branchId: id, ...dto, updatedById },
        update: { ...dto, updatedById },
      });
      const diff = diffSnapshots(before ?? {}, { ...dto });
      if (diff) {
        await this.audit.record(tx, {
          action: 'branch.settings-updated',
          entityType: 'branch',
          entityId: id,
          ...diff,
        });
      }
      return toBranchSettingsDto(id, after);
    });
  }

  /**
   * A live branch the principal may access, with its effective timezone (the
   * branch's own, else the business's). 404 otherwise. For other modules.
   */
  async requireAccessible(
    tx: Tx,
    branchId: string,
  ): Promise<Branch & { effectiveTimezone: string }> {
    const branch = await this.find(tx, branchId);
    return {
      ...branch,
      effectiveTimezone: branch.timezone ?? RequestContext.requireTenantRegion().timezone,
    };
  }

  /** The branch's setting overrides (null: none), in the caller's transaction. */
  settingsFor(tx: Tx, branchId: string): Promise<BranchSetting | null> {
    return tx.branchSetting.findUnique({
      where: { tenantId_branchId: { tenantId: RequestContext.requireTenantId(), branchId } },
    });
  }

  /** 422 unless every id is a live branch of the tenant (used for member branch access). */
  async assertBranchesExist(tx: Tx, tenantId: string, ids: readonly string[]): Promise<void> {
    if (!ids.length) return;
    const unique = [...new Set(ids)];
    const found = await tx.branch.count({
      where: { tenantId, id: { in: unique }, deletedAt: null },
    });
    if (found !== unique.length) {
      throw businessRule('UNKNOWN_BRANCH', 'One or more branches do not exist');
    }
  }

  /** Active branches the principal may act in, for the branch switcher. */
  async options(
    tx: Tx,
    tenantId: string,
    access: 'ALL' | readonly string[],
  ): Promise<BranchOption[]> {
    const rows = await tx.branch.findMany({
      where: {
        tenantId,
        deletedAt: null,
        status: 'ACTIVE',
        ...(access === 'ALL' ? {} : { id: { in: [...access] } }),
      },
      select: { id: true, name: true, code: true, timezone: true },
      orderBy: { name: 'asc' },
    });
    return rows;
  }

  private async insert(
    tx: Tx,
    tenantId: string,
    dto: CreateBranchDto,
    actor?: AuditActor,
  ): Promise<Branch> {
    let branch: Branch;
    try {
      branch = await tx.branch.create({ data: { ...dto, tenantId } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict(
          'BRANCH_CODE_TAKEN',
          'This branch code is already used (codes are never reused, even after a branch is deleted)',
        );
      }
      throw error;
    }
    await this.audit.record(tx, {
      action: 'branch.created',
      entityType: 'branch',
      entityId: branch.id,
      tenantId,
      after: { name: branch.name, code: branch.code },
      ...(actor ? { actor } : {}),
    });
    return branch;
  }

  private setStatus(id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<BranchResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const branch = await this.find(tx, id);
      RequestContext.assertBranchAccess(id);
      if (branch.status === status) return toBranchDto(branch);
      if (status === 'INACTIVE') {
        // Serialise concurrent deactivations so two requests can't each leave
        // the other branch as "the last one".
        await tx.$queryRaw`SELECT id FROM branches WHERE tenant_id = ${tenantId}::uuid AND deleted_at IS NULL FOR UPDATE`;
        const active = await tx.branch.count({
          where: { tenantId, status: 'ACTIVE', deletedAt: null },
        });
        if (active <= 1) {
          throw businessRule('LAST_ACTIVE_BRANCH', 'A business needs at least one active branch');
        }
      }
      const updated = await tx.branch.update({ where: { id }, data: { status } });
      await this.audit.record(tx, {
        action: status === 'ACTIVE' ? 'branch.activated' : 'branch.deactivated',
        entityType: 'branch',
        entityId: id,
        before: { status: branch.status },
        after: { status },
      });
      return toBranchDto(updated);
    });
  }

  /** 404 for unknown, deleted, other-tenant and inaccessible branches alike. */
  private async find(tx: Tx, id: string): Promise<Branch> {
    const branch = await tx.branch.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), deletedAt: null },
    });
    if (!branch || !RequestContext.canAccessBranch(id)) {
      throw new NotFoundException('Branch not found');
    }
    return branch;
  }
}

export function toBranchDto(branch: Branch): BranchResponseDto {
  return {
    id: branch.id,
    name: branch.name,
    code: branch.code,
    status: branch.status,
    phone: branch.phone,
    email: branch.email,
    addressLine1: branch.addressLine1,
    addressLine2: branch.addressLine2,
    city: branch.city,
    region: branch.region,
    postalCode: branch.postalCode,
    timezone: branch.timezone,
    createdAt: branch.createdAt.toISOString(),
    updatedAt: branch.updatedAt.toISOString(),
  };
}

function toBranchSettingsDto(
  branchId: string,
  settings: {
    invoicePrefix: string | null;
    invoiceFooter: string | null;
    serviceChargeRate: Prisma.Decimal | null;
    updatedAt: Date;
  } | null,
): BranchSettingsResponseDto {
  return {
    branchId,
    invoicePrefix: settings?.invoicePrefix ?? null,
    invoiceFooter: settings?.invoiceFooter ?? null,
    serviceChargeRate: settings?.serviceChargeRate?.toFixed(4) ?? null,
    updatedAt: settings?.updatedAt.toISOString() ?? null,
  };
}
