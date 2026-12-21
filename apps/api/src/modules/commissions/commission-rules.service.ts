import { Injectable, NotFoundException } from '@nestjs/common';
import {
  compareMoney,
  type CommissionCalcType,
  type CommissionItemType,
  type CommissionRuleInput,
  ruleSpecificity,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { EmployeesService } from '../employees/employees.service.js';
import { ServicesService } from '../services/services.service.js';
import type {
  CommissionRuleResponseDto,
  CreateCommissionRuleDto,
  UpdateCommissionRuleDto,
} from './dto/commissions.dto.js';

type Tx = TenantTransaction;

const RULE_INCLUDE = {
  employee: { select: { id: true, fullName: true } },
  service: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  tiers: { orderBy: { fromAmount: 'asc' } },
} as const satisfies Prisma.CommissionRuleInclude;

type RuleRow = Prisma.CommissionRuleGetPayload<{ include: typeof RULE_INCLUDE }>;

/** An active rule as the engine needs it, plus its name (frozen on what it pays). */
export type ActiveRule = CommissionRuleInput & { name: string };

interface RuleFields {
  name: string;
  itemType: CommissionItemType;
  employeeId: string | null;
  serviceId: string | null;
  categoryId: string | null;
  calcType: CommissionCalcType;
  rate: string | null;
  fixedAmount: string | null;
  tiers: { fromAmount: string; rate: string }[];
  isActive: boolean;
}

/**
 * Commission rules (BR-C1): per service, category or person (or any
 * combination of a person with one of the others), a percentage of the net
 * amount (optionally tiered by month-to-date sales) or a fixed amount per
 * unit. Editing a rule changes what future sales earn; commissions already
 * earned keep the figures frozen on them (BR-C2). Rules are deactivated,
 * never deleted.
 */
@Injectable()
export class CommissionRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly services: ServicesService,
  ) {}

  list(): Promise<CommissionRuleResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const rows = await tx.commissionRule.findMany({
        where: { tenantId: RequestContext.requireTenantId() },
        include: RULE_INCLUDE,
        orderBy: [{ isActive: 'desc' }, { itemType: 'asc' }, { name: 'asc' }],
      });
      return rows.map(toRuleDto);
    });
  }

  create(dto: CreateCommissionRuleDto): Promise<CommissionRuleResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const fields = await this.validate(tx, {
        name: dto.name,
        itemType: dto.itemType,
        employeeId: dto.employeeId ?? null,
        serviceId: dto.serviceId ?? null,
        categoryId: dto.categoryId ?? null,
        calcType: dto.calcType,
        rate: dto.rate ?? null,
        fixedAmount: dto.fixedAmount ?? null,
        tiers: dto.tiers ?? [],
        isActive: dto.isActive ?? true,
      });
      const tenantId = RequestContext.requireTenantId();
      const created = await write(() =>
        tx.commissionRule.create({
          data: {
            tenantId,
            ...columns(fields),
            createdById: RequestContext.requirePrincipal().userId,
            tiers: { create: fields.tiers.map((t) => ({ ...t })) },
          },
          include: RULE_INCLUDE,
        }),
      );
      await this.audit.record(tx, {
        action: 'commission-rule.created',
        entityType: 'commission-rule',
        entityId: created.id,
        after: snapshot(fields),
      });
      return toRuleDto(created);
    });
  }

  update(id: string, dto: UpdateCommissionRuleDto): Promise<CommissionRuleResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const current = await this.find(tx, id);
      const before = fieldsOf(current);
      const merged: RuleFields = {
        name: dto.name ?? before.name,
        itemType: dto.itemType ?? before.itemType,
        employeeId: dto.employeeId !== undefined ? dto.employeeId : before.employeeId,
        serviceId: dto.serviceId !== undefined ? dto.serviceId : before.serviceId,
        categoryId: dto.categoryId !== undefined ? dto.categoryId : before.categoryId,
        calcType: dto.calcType ?? before.calcType,
        rate: dto.rate !== undefined ? dto.rate : before.rate,
        fixedAmount: dto.fixedAmount !== undefined ? dto.fixedAmount : before.fixedAmount,
        tiers: dto.tiers ?? before.tiers,
        isActive: dto.isActive ?? before.isActive,
      };
      // Switching to a fixed amount drops the percentage and its tiers.
      if (dto.calcType === 'FIXED') {
        if (dto.rate === undefined) merged.rate = null;
        if (dto.tiers === undefined) merged.tiers = [];
      }
      if (dto.calcType === 'PERCENT' && dto.fixedAmount === undefined) merged.fixedAmount = null;
      const fields = await this.validate(tx, merged);
      const tenantId = RequestContext.requireTenantId();
      await tx.commissionRuleTier.deleteMany({ where: { tenantId, ruleId: id } });
      const updated = await write(() =>
        tx.commissionRule.update({
          where: { id },
          data: {
            ...columns(fields),
            tiers: { create: fields.tiers.map((t) => ({ ...t })) },
          },
          include: RULE_INCLUDE,
        }),
      );
      await this.audit.record(tx, {
        action: 'commission-rule.updated',
        entityType: 'commission-rule',
        entityId: id,
        before: snapshot(before),
        after: snapshot(fields),
      });
      return toRuleDto(updated);
    });
  }

  /** Active rules for the engine, in the caller's transaction. */
  async activeRules(tx: Tx): Promise<ActiveRule[]> {
    const rows = await tx.commissionRule.findMany({
      where: { tenantId: RequestContext.requireTenantId(), isActive: true },
      include: { tiers: { orderBy: { fromAmount: 'asc' } } },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      itemType: r.itemType,
      employeeId: r.employeeId,
      serviceId: r.serviceId,
      categoryId: r.categoryId,
      calcType: r.calcType,
      rate: r.rate?.toFixed(4) ?? null,
      fixedAmount: r.fixedAmount?.toFixed(2) ?? null,
      tiers: r.tiers.map((t) => ({ fromAmount: t.fromAmount.toFixed(2), rate: t.rate.toFixed(4) })),
    }));
  }

  private async find(tx: Tx, id: string): Promise<RuleRow> {
    const row = await tx.commissionRule.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: RULE_INCLUDE,
    });
    if (!row) throw new NotFoundException('Commission rule not found');
    return row;
  }

  /** Business rules of a rule; resolves and checks the people, services and categories. */
  private async validate(tx: Tx, fields: RuleFields): Promise<RuleFields> {
    if (fields.serviceId && fields.categoryId) {
      throw businessRule('ONE_TARGET', 'A rule can target a service or a category, not both');
    }
    if (fields.itemType !== 'SERVICE' && (fields.serviceId || fields.categoryId)) {
      throw businessRule(
        'TARGET_NOT_FOR_CUSTOM',
        'Rules for custom items and products cannot target a service or a category',
      );
    }
    if (fields.calcType === 'PERCENT') {
      if (fields.rate === null) throw businessRule('RATE_REQUIRED', 'Give the percentage');
      if (fields.fixedAmount !== null) {
        throw businessRule('CALC_MISMATCH', 'A percentage rule has no fixed amount');
      }
      const thresholds = fields.tiers.map((t) => t.fromAmount);
      for (let i = 1; i < thresholds.length; i++) {
        if (compareMoney(thresholds[i - 1]!, thresholds[i]!) >= 0) {
          throw businessRule(
            'INVALID_TIERS',
            'Tier thresholds must be different and listed from lowest to highest',
          );
        }
      }
    } else {
      if (fields.fixedAmount === null) {
        throw businessRule('AMOUNT_REQUIRED', 'Give the amount paid per unit');
      }
      if (fields.rate !== null || fields.tiers.length) {
        throw businessRule('CALC_MISMATCH', 'A fixed-amount rule has no percentage or tiers');
      }
    }
    if (fields.employeeId) {
      const [employee] = await this.employees.directory(tx, [fields.employeeId]);
      if (!employee || employee.deletedAt) {
        throw businessRule('UNKNOWN_EMPLOYEE', 'This staff member does not exist');
      }
    }
    if (fields.serviceId) await this.services.assertExist(tx, [fields.serviceId]);
    await this.services.assertCategory(tx, fields.categoryId);
    return {
      ...fields,
      tiers: fields.tiers.map((t) => ({ fromAmount: t.fromAmount, rate: t.rate })),
    };
  }
}

/** One active rule per target (partial unique index) → 409 RULE_EXISTS. */
async function write<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict(
        'RULE_EXISTS',
        'An active rule already covers these lines for this person, service or category. Change it, or deactivate it first.',
      );
    }
    throw error;
  }
}

const columns = (f: RuleFields) => ({
  name: f.name,
  itemType: f.itemType,
  employeeId: f.employeeId,
  serviceId: f.serviceId,
  categoryId: f.categoryId,
  calcType: f.calcType,
  rate: f.rate,
  fixedAmount: f.fixedAmount,
  isActive: f.isActive,
});

const snapshot = (f: RuleFields) => ({
  ...columns(f),
  tiers: f.tiers.map((t) => `${t.fromAmount}: ${t.rate}%`).join(', '),
});

function fieldsOf(row: RuleRow): RuleFields {
  return {
    name: row.name,
    itemType: row.itemType,
    employeeId: row.employeeId,
    serviceId: row.serviceId,
    categoryId: row.categoryId,
    calcType: row.calcType,
    rate: row.rate?.toFixed(4) ?? null,
    fixedAmount: row.fixedAmount?.toFixed(2) ?? null,
    tiers: row.tiers.map((t) => ({ fromAmount: t.fromAmount.toFixed(2), rate: t.rate.toFixed(4) })),
    isActive: row.isActive,
  };
}

export function toRuleDto(row: RuleRow): CommissionRuleResponseDto {
  return {
    id: row.id,
    name: row.name,
    itemType: row.itemType,
    employee: row.employee,
    service: row.service,
    category: row.category,
    calcType: row.calcType,
    rate: row.rate?.toFixed(4) ?? null,
    fixedAmount: row.fixedAmount?.toFixed(2) ?? null,
    tiers: row.tiers.map((t) => ({ fromAmount: t.fromAmount.toFixed(2), rate: t.rate.toFixed(4) })),
    isActive: row.isActive,
    specificity: ruleSpecificity(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
