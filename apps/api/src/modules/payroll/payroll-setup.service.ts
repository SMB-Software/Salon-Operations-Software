import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { localDate, sumMoney } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { EmployeesService, type StaffDirectoryEntry } from '../employees/employees.service.js';
import type {
  AdvanceResponseDto,
  ContributionRuleResponseDto,
  CreateAdvanceDto,
  CreateContributionRuleDto,
  CreateSalaryStructureDto,
  ListAdvancesQuery,
  PayrollEmployeeResponseDto,
  SalaryItemDto,
  SalaryStructureResponseDto,
  UpdateContributionRuleDto,
  UpdateSalaryStructureDto,
} from './dto/payroll.dto.js';

type Tx = TenantTransaction;

const STRUCTURE_INCLUDE = {
  items: { orderBy: { sortOrder: 'asc' } },
} as const satisfies Prisma.SalaryStructureInclude;
type StructureRow = Prisma.SalaryStructureGetPayload<{ include: typeof STRUCTURE_INCLUDE }>;

type AdvanceRow = Prisma.EmployeeAdvanceGetPayload<{
  include: { employee: { select: { fullName: true } } };
}>;

const money = (value: Prisma.Decimal) => value.toFixed(2);

/** What a payroll calculation needs, as of a period's last day. */
export interface PayrollSetup {
  /** The structure in force on the period's last day, per person. */
  structures: Map<string, StructureRow>;
  contributions: {
    id: string;
    name: string;
    kind: 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
    rate: string;
    includesCommission: boolean;
  }[];
  /** Open advances per person, oldest first. */
  advances: Map<string, { id: string; outstanding: string; installment: string | null }[]>;
}

/**
 * Payroll set-up (BR-C3): each person's salary structure over time (basic
 * salary, recurring allowances and deductions), the business's statutory
 * contribution rules (EPF/ETF as tenant data, never hard-coded) and salary
 * advances. Payroll is business-wide: managing it needs access to every
 * branch.
 */
@Injectable()
export class PayrollSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  // ---------------------------------------------------------------------------
  // People and salary structures
  // ---------------------------------------------------------------------------

  /** Live staff with the structure in force today and what they still owe in advances. */
  employeesWithPay(): Promise<PayrollEmployeeResponseDto[]> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const today = localDate(new Date(), RequestContext.requireTenantRegion().timezone);
      const staff = await this.employees.directory(tx);
      const structures = await tx.salaryStructure.findMany({
        where: { tenantId },
        include: STRUCTURE_INCLUDE,
        orderBy: { effectiveFrom: 'desc' },
      });
      const advances = await tx.employeeAdvance.groupBy({
        by: ['employeeId'],
        where: { tenantId, status: 'OPEN' },
        _sum: { amount: true, recoveredAmount: true },
      });
      return staff.map((e) => {
        const mine = structures.filter((s) => s.employeeId === e.id);
        const current =
          mine.find((s) => fromDateColumn(s.effectiveFrom) <= today) ?? mine.at(-1) ?? null;
        const owed = advances.find((a) => a.employeeId === e.id);
        return {
          id: e.id,
          fullName: e.fullName,
          jobTitle: e.jobTitle,
          branchId: e.branchId,
          status: e.status,
          salary: current ? toStructureDto(current) : null,
          outstandingAdvances: owed
            ? money(
                (owed._sum.amount ?? new Prisma.Decimal(0)).minus(owed._sum.recoveredAmount ?? 0),
              )
            : '0.00',
        };
      });
    });
  }

  structures(employeeId: string): Promise<SalaryStructureResponseDto[]> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.requireEmployee(tx, employeeId);
      const rows = await tx.salaryStructure.findMany({
        where: { tenantId: RequestContext.requireTenantId(), employeeId },
        include: STRUCTURE_INCLUDE,
        orderBy: { effectiveFrom: 'desc' },
      });
      return rows.map(toStructureDto);
    });
  }

  createStructure(dto: CreateSalaryStructureDto): Promise<SalaryStructureResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.requireEmployee(tx, dto.employeeId);
      const tenantId = RequestContext.requireTenantId();
      const items = checkItems(dto.items ?? []);
      const created = await writeStructure(() =>
        tx.salaryStructure.create({
          data: {
            tenantId,
            employeeId: employee.id,
            effectiveFrom: dateColumn(dto.effectiveFrom),
            basicSalary: dto.basicSalary,
            statutoryApplies: dto.statutoryApplies ?? true,
            notes: dto.notes ?? null,
            createdById: RequestContext.requirePrincipal().userId,
            items: { create: items.map((item, i) => ({ ...item, sortOrder: i })) },
          },
          include: STRUCTURE_INCLUDE,
        }),
      );
      await this.audit.record(tx, {
        action: 'salary-structure.created',
        entityType: 'employee',
        entityId: employee.id,
        after: structureSnapshot(created),
        metadata: { employee: employee.fullName },
      });
      return toStructureDto(created);
    });
  }

  updateStructure(id: string, dto: UpdateSalaryStructureDto): Promise<SalaryStructureResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const current = await this.findStructure(tx, id);
      if (dto.items) {
        const items = checkItems(dto.items);
        await tx.salaryStructureItem.deleteMany({ where: { tenantId, structureId: id } });
        await tx.salaryStructureItem.createMany({
          data: items.map((item, i) => ({ tenantId, structureId: id, ...item, sortOrder: i })),
        });
      }
      const updated = await writeStructure(() =>
        tx.salaryStructure.update({
          where: { id },
          data: {
            ...(dto.effectiveFrom ? { effectiveFrom: dateColumn(dto.effectiveFrom) } : {}),
            ...(dto.basicSalary !== undefined ? { basicSalary: dto.basicSalary } : {}),
            ...(dto.statutoryApplies !== undefined
              ? { statutoryApplies: dto.statutoryApplies }
              : {}),
            ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          },
          include: STRUCTURE_INCLUDE,
        }),
      );
      await this.audit.record(tx, {
        action: 'salary-structure.updated',
        entityType: 'employee',
        entityId: current.employeeId,
        before: structureSnapshot(current),
        after: structureSnapshot(updated),
      });
      return toStructureDto(updated);
    });
  }

  /** Locked payrolls keep the figures they were paid with. */
  removeStructure(id: string): Promise<void> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const current = await this.findStructure(tx, id);
      await tx.salaryStructure.delete({ where: { id } });
      await this.audit.record(tx, {
        action: 'salary-structure.deleted',
        entityType: 'employee',
        entityId: current.employeeId,
        before: structureSnapshot(current),
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Statutory contributions
  // ---------------------------------------------------------------------------

  contributionRules(): Promise<ContributionRuleResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const rows = await tx.payrollContributionRule.findMany({
        where: { tenantId: RequestContext.requireTenantId() },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
      return rows.map(toContributionDto);
    });
  }

  createContributionRule(dto: CreateContributionRuleDto): Promise<ContributionRuleResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await tx.payrollContributionRule.create({
        data: {
          tenantId: RequestContext.requireTenantId(),
          name: dto.name,
          kind: dto.kind,
          rate: dto.rate,
          includesCommission: dto.includesCommission ?? false,
          isActive: dto.isActive ?? true,
          sortOrder: dto.sortOrder ?? 0,
        },
      });
      await this.audit.record(tx, {
        action: 'payroll-contribution.created',
        entityType: 'payroll-contribution',
        entityId: row.id,
        after: { name: row.name, kind: row.kind, rate: row.rate.toFixed(4) },
      });
      return toContributionDto(row);
    });
  }

  updateContributionRule(
    id: string,
    dto: UpdateContributionRuleDto,
  ): Promise<ContributionRuleResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const current = await tx.payrollContributionRule.findFirst({
        where: { id, tenantId: RequestContext.requireTenantId() },
      });
      if (!current) throw new NotFoundException('Contribution rule not found');
      const row = await tx.payrollContributionRule.update({ where: { id }, data: { ...dto } });
      await this.audit.record(tx, {
        action: 'payroll-contribution.updated',
        entityType: 'payroll-contribution',
        entityId: id,
        before: { ...toContributionDto(current) },
        after: { ...toContributionDto(row) },
      });
      return toContributionDto(row);
    });
  }

  // ---------------------------------------------------------------------------
  // Advances
  // ---------------------------------------------------------------------------

  advances(query: ListAdvancesQuery): Promise<AdvanceResponseDto[]> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const rows = await tx.employeeAdvance.findMany({
        where: {
          tenantId: RequestContext.requireTenantId(),
          ...(query.employeeId ? { employeeId: query.employeeId } : {}),
          ...(query.status ? { status: query.status } : {}),
        },
        include: { employee: { select: { fullName: true } } },
        orderBy: [{ issuedOn: 'desc' }, { createdAt: 'desc' }],
        take: 200,
      });
      return rows.map(toAdvanceDto);
    });
  }

  createAdvance(dto: CreateAdvanceDto): Promise<AdvanceResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.requireEmployee(tx, dto.employeeId);
      if (dto.installmentAmount && Number(dto.installmentAmount) > Number(dto.amount)) {
        throw businessRule(
          'INSTALLMENT_TOO_LARGE',
          'The installment cannot be more than the advance',
        );
      }
      const principal = RequestContext.requirePrincipal();
      const row = await tx.employeeAdvance.create({
        data: {
          tenantId: RequestContext.requireTenantId(),
          employeeId: employee.id,
          amount: dto.amount,
          issuedOn: dateColumn(dto.issuedOn),
          reason: dto.reason,
          installmentAmount: dto.installmentAmount ?? null,
          createdById: principal.userId,
          createdByName: principal.fullName,
        },
        include: { employee: { select: { fullName: true } } },
      });
      await this.audit.record(tx, {
        action: 'advance.created',
        entityType: 'employee',
        entityId: employee.id,
        after: {
          advanceId: row.id,
          amount: dto.amount,
          installment: dto.installmentAmount ?? null,
        },
        metadata: { employee: employee.fullName, reason: dto.reason },
      });
      return toAdvanceDto(row);
    });
  }

  /** Only an advance nothing was recovered from yet (a mistake) can be cancelled. */
  cancelAdvance(id: string): Promise<AdvanceResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const current = await tx.employeeAdvance.findFirst({
        where: { id, tenantId: RequestContext.requireTenantId() },
      });
      if (!current) throw new NotFoundException('Advance not found');
      if (current.status !== 'OPEN' || !current.recoveredAmount.isZero()) {
        throw businessRule(
          'ADVANCE_NOT_CANCELLABLE',
          'Only an open advance with nothing recovered yet can be cancelled',
        );
      }
      const row = await tx.employeeAdvance.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
        include: { employee: { select: { fullName: true } } },
      });
      await this.audit.record(tx, {
        action: 'advance.cancelled',
        entityType: 'employee',
        entityId: current.employeeId,
        before: { advanceId: id, amount: money(current.amount), status: 'OPEN' },
        after: { status: 'CANCELLED' },
      });
      return toAdvanceDto(row);
    });
  }

  // ---------------------------------------------------------------------------
  // For payroll runs (in the run's transaction)
  // ---------------------------------------------------------------------------

  async forPayroll(tx: Tx, endDate: string): Promise<PayrollSetup> {
    const tenantId = RequestContext.requireTenantId();
    const structures = await tx.salaryStructure.findMany({
      where: { tenantId, effectiveFrom: { lte: dateColumn(endDate) } },
      include: STRUCTURE_INCLUDE,
      orderBy: { effectiveFrom: 'desc' },
    });
    const current = new Map<string, StructureRow>();
    for (const s of structures) if (!current.has(s.employeeId)) current.set(s.employeeId, s);

    const rules = await tx.payrollContributionRule.findMany({
      where: { tenantId, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    const open = await tx.employeeAdvance.findMany({
      where: { tenantId, status: 'OPEN', issuedOn: { lte: dateColumn(endDate) } },
      orderBy: [{ issuedOn: 'asc' }, { createdAt: 'asc' }],
    });
    const advances = new Map<
      string,
      { id: string; outstanding: string; installment: string | null }[]
    >();
    for (const a of open) {
      const list = advances.get(a.employeeId) ?? [];
      list.push({
        id: a.id,
        outstanding: money(a.amount.minus(a.recoveredAmount)),
        installment: a.installmentAmount ? money(a.installmentAmount) : null,
      });
      advances.set(a.employeeId, list);
    }
    return {
      structures: current,
      contributions: rules.map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind,
        rate: r.rate.toFixed(4),
        includesCommission: r.includesCommission,
      })),
      advances,
    };
  }

  /**
   * Adds what a locked payroll recovered to each advance; an advance paid
   * back in full is settled. 409 PAYROLL_CHANGED if an advance was cancelled
   * or recovered elsewhere since the payroll was approved.
   */
  async recover(
    tx: Tx,
    recoveries: readonly { advanceId: string; amount: string }[],
  ): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    const byAdvance = new Map<string, string>();
    for (const r of recoveries) {
      byAdvance.set(r.advanceId, sumMoney([byAdvance.get(r.advanceId) ?? '0', r.amount]));
    }
    for (const [advanceId, amount] of [...byAdvance].sort(([a], [b]) => a.localeCompare(b))) {
      await tx.$queryRaw`SELECT id FROM employee_advances
        WHERE id = ${advanceId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
      const advance = await tx.employeeAdvance.findFirst({ where: { id: advanceId, tenantId } });
      const recovered = advance?.recoveredAmount.plus(amount);
      if (
        !advance ||
        advance.status !== 'OPEN' ||
        !recovered ||
        recovered.greaterThan(advance.amount)
      ) {
        throw conflict(
          'PAYROLL_CHANGED',
          'An advance changed since this payroll was approved. Reopen it and recalculate.',
        );
      }
      await tx.employeeAdvance.update({
        where: { id: advanceId },
        data: {
          recoveredAmount: recovered,
          ...(recovered.equals(advance.amount) ? { status: 'SETTLED' as const } : {}),
        },
      });
    }
  }

  private async requireEmployee(tx: Tx, id: string): Promise<StaffDirectoryEntry> {
    const [employee] = await this.employees.directory(tx, [id]);
    if (!employee || employee.deletedAt) {
      throw businessRule('UNKNOWN_EMPLOYEE', 'This staff member does not exist');
    }
    return employee;
  }

  private async findStructure(tx: Tx, id: string): Promise<StructureRow> {
    const row = await tx.salaryStructure.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: STRUCTURE_INCLUDE,
    });
    if (!row) throw new NotFoundException('Salary structure not found');
    return row;
  }
}

/** Payroll covers the whole business: 403 for members limited to some branches. */
export function assertAllBranches(): void {
  if (RequestContext.branchFilter() !== null) {
    throw new ForbiddenException('Payroll covers every branch: it needs access to all branches');
  }
}

function checkItems(items: readonly SalaryItemDto[]) {
  return items.map((item) => {
    if (item.statutory && item.type !== 'EARNING') {
      throw businessRule('STATUTORY_DEDUCTION', 'Only earnings can count as statutory earnings');
    }
    return {
      type: item.type,
      name: item.name,
      amount: item.amount,
      statutory: item.statutory ?? false,
    };
  });
}

/** One structure per person and start date → 409 STRUCTURE_EXISTS. */
async function writeStructure<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict(
        'STRUCTURE_EXISTS',
        'This person already has a salary structure from that date',
      );
    }
    throw error;
  }
}

const structureSnapshot = (s: StructureRow) => ({
  effectiveFrom: fromDateColumn(s.effectiveFrom),
  basicSalary: money(s.basicSalary),
  statutoryApplies: s.statutoryApplies,
  items: s.items.map((i) => `${i.type} ${i.name} ${money(i.amount)}`).join('; '),
});

export function toStructureDto(row: StructureRow): SalaryStructureResponseDto {
  return {
    id: row.id,
    employeeId: row.employeeId,
    effectiveFrom: fromDateColumn(row.effectiveFrom),
    basicSalary: money(row.basicSalary),
    statutoryApplies: row.statutoryApplies,
    notes: row.notes,
    items: row.items.map((i) => ({
      id: i.id,
      type: i.type,
      name: i.name,
      amount: money(i.amount),
      statutory: i.statutory,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toContributionDto(row: {
  id: string;
  name: string;
  kind: 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
  rate: Prisma.Decimal;
  includesCommission: boolean;
  isActive: boolean;
  sortOrder: number;
}): ContributionRuleResponseDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    rate: row.rate.toFixed(4),
    includesCommission: row.includesCommission,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
  };
}

function toAdvanceDto(row: AdvanceRow): AdvanceResponseDto {
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeName: row.employee.fullName,
    amount: money(row.amount),
    issuedOn: fromDateColumn(row.issuedOn),
    reason: row.reason,
    installmentAmount: row.installmentAmount ? money(row.installmentAmount) : null,
    recoveredAmount: money(row.recoveredAmount),
    outstanding: money(row.amount.minus(row.recoveredAmount)),
    status: row.status,
    createdBy: { userId: row.createdById, name: row.createdByName },
    createdAt: row.createdAt.toISOString(),
  };
}
