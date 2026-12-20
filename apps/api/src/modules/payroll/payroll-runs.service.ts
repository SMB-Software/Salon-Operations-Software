import { Injectable, NotFoundException } from '@nestjs/common';
import { computePayslip, monthRange, type PayslipResult, sumMoney } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { type PayrollPeriod, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CommissionsService, type UnsettledPay } from '../commissions/commissions.service.js';
import { EmployeesService, type StaffDirectoryEntry } from '../employees/employees.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type {
  AddPayrollItemDto,
  CreatePayrollRunDto,
  ListPayrollRunsQuery,
  PayrollResponseDto,
  PayrollRunResponseDto,
  PayrollRunSummaryResponseDto,
  PayslipResponseDto,
} from './dto/payroll.dto.js';
import { assertAllBranches, PayrollSetupService } from './payroll-setup.service.js';

type Tx = TenantTransaction;

const PAYROLL_INCLUDE = {
  items: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
} as const satisfies Prisma.PayrollInclude;
type PayrollRow = Prisma.PayrollGetPayload<{ include: typeof PAYROLL_INCLUDE }>;
type RunRow = PayrollPeriod & { _count: { payrolls: number } };

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const money = (value: Prisma.Decimal) => value.toFixed(2);
const ZERO = '0.00';

/** One person's payslip as the current data would make it. */
interface Planned {
  employee: StaffDirectoryEntry;
  basicSalary: string;
  pay: UnsettledPay;
  result: PayslipResult;
}

/**
 * Payroll runs (BR-C3): one per calendar month, business-wide.
 *
 *   DRAFT    calculated from salary structures, unpaid commission and tips,
 *            statutory rules and open advances; recalculate and add manual
 *            lines freely.
 *   APPROVED signed off (payroll.approve): only if the figures still match
 *            the data; frozen by the database. Can be reopened.
 *   LOCKED   final: the commissions and tips it pays are marked paid out and
 *            advance recoveries are booked. Nothing changes afterwards.
 *
 * Runs are locked in order: a new run needs every earlier run locked, and
 * commission or tips earned up to the period's end that no locked payroll
 * paid yet are included (late refunds become clawbacks next month).
 */
@Injectable()
export class PayrollRunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly setup: PayrollSetupService,
    private readonly commissions: CommissionsService,
    private readonly employees: EmployeesService,
    private readonly tenants: TenantsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  list(query: ListPayrollRunsQuery): Promise<PaginatedResult<PayrollRunSummaryResponseDto>> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const where: Prisma.PayrollPeriodWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.status ? { status: query.status } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.payrollPeriod.findMany({
          where,
          include: { _count: { select: { payrolls: true } } },
          orderBy: { startDate: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.payrollPeriod.count({ where }),
      ]);
      return PaginatedResult.of(rows.map(toRunSummaryDto), total, query);
    });
  }

  get(id: string): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant((tx) => this.load(tx, id));
  }

  /** One payslip: anyone with payroll.view, or its own person once the run is locked. */
  payslip(payrollId: string): Promise<PayslipResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await tx.payroll.findFirst({
        where: { id: payrollId, tenantId: RequestContext.requireTenantId() },
        include: { ...PAYROLL_INCLUDE, period: true, branch: { select: { name: true } } },
      });
      if (!row) throw new NotFoundException('Payslip not found');
      const seesAll =
        RequestContext.hasPermission('payroll.view') && RequestContext.branchFilter() === null;
      if (!seesAll) {
        const own = await this.employees.findByUser(tx, RequestContext.requirePrincipal().userId);
        if (own?.id !== row.employeeId || row.period.status !== 'LOCKED') {
          throw new NotFoundException('Payslip not found');
        }
      }
      const { tenant, settings } = await this.tenants.forDocuments(tx);
      return {
        payroll: toPayrollDto(row),
        run: {
          id: row.period.id,
          name: row.period.name,
          startDate: fromDateColumn(row.period.startDate),
          endDate: fromDateColumn(row.period.endDate),
          status: row.period.status,
          currencyCode: row.period.currencyCode,
        },
        business: {
          name: tenant.name,
          legalName: tenant.legalName,
          addressLines: [
            settings.addressLine1,
            settings.addressLine2,
            [settings.city, settings.postalCode].filter(Boolean).join(' '),
          ].filter((l): l is string => Boolean(l)),
        },
        branchName: row.branch.name,
      };
    });
  }

  /** The caller's own payslips (locked runs), newest first. */
  myPayslips(): Promise<
    (PayrollResponseDto & { runId: string; runName: string; endDate: string })[]
  > {
    return this.prisma.withCurrentTenant(async (tx) => {
      const own = await this.employees.findByUser(tx, RequestContext.requirePrincipal().userId);
      if (!own)
        throw businessRule('NO_STAFF_PROFILE', 'Your login is not linked to a staff profile');
      const rows = await tx.payroll.findMany({
        where: {
          tenantId: RequestContext.requireTenantId(),
          employeeId: own.id,
          period: { status: 'LOCKED' },
        },
        include: {
          ...PAYROLL_INCLUDE,
          period: { select: { id: true, name: true, endDate: true } },
        },
        orderBy: { period: { startDate: 'desc' } },
        take: 36,
      });
      return rows.map((r) => ({
        ...toPayrollDto(r),
        runId: r.period.id,
        runName: r.period.name,
        endDate: fromDateColumn(r.period.endDate),
      }));
    });
  }

  // ---------------------------------------------------------------------------
  // Draft
  // ---------------------------------------------------------------------------

  create(dto: CreatePayrollRunDto): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      // One run at a time: serialise creation per business.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payroll:${tenantId}`}, 0))`;
      const open = await tx.payrollPeriod.findFirst({
        where: { tenantId, status: { not: 'LOCKED' } },
      });
      if (open) {
        throw conflict('PAYROLL_OPEN', `Finish the ${open.name} payroll (lock or delete it) first`);
      }
      const { start, end } = monthRange(dto.month);
      const last = await tx.payrollPeriod.findFirst({
        where: { tenantId },
        orderBy: { endDate: 'desc' },
      });
      if (last && fromDateColumn(last.endDate) >= start) {
        throw businessRule(
          'PERIOD_NOT_AFTER_LAST',
          `Payroll has already been run up to ${fromDateColumn(last.endDate)}`,
        );
      }
      const principal = RequestContext.requirePrincipal();
      const [year, month] = dto.month.split('-').map(Number) as [number, number];
      let period: PayrollPeriod;
      try {
        period = await tx.payrollPeriod.create({
          data: {
            tenantId,
            name: `${MONTHS[month - 1]} ${year}`,
            startDate: dateColumn(start),
            endDate: dateColumn(end),
            currencyCode: await this.tenants.currencyCode(tx),
            createdById: principal.userId,
            createdByName: principal.fullName,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict('PERIOD_EXISTS', 'There is already a payroll for this month');
        }
        throw error;
      }
      await this.calculate(tx, period);
      await this.audit.record(tx, {
        action: 'payroll.created',
        entityType: 'payroll-run',
        entityId: period.id,
        after: { name: period.name, startDate: start, endDate: end },
      });
      return this.load(tx, period.id);
    });
  }

  recalculate(id: string): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const period = await this.lockRun(tx, id, 'DRAFT');
      await this.calculate(tx, period);
      return this.load(tx, id);
    });
  }

  addItem(
    runId: string,
    payrollId: string,
    dto: AddPayrollItemDto,
  ): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const period = await this.lockRun(tx, runId, 'DRAFT');
      const payroll = await this.findPayroll(tx, runId, payrollId);
      if (dto.statutory && dto.type !== 'EARNING') {
        throw businessRule('STATUTORY_DEDUCTION', 'Only earnings can count as statutory earnings');
      }
      await tx.payrollItem.create({
        data: {
          tenantId: period.tenantId,
          payrollId,
          type: dto.type,
          category: 'OTHER',
          name: dto.name,
          amount: dto.amount,
          isManual: true,
          statutory: dto.statutory ?? false,
          sortOrder: 900,
        },
      });
      await this.calculate(tx, period);
      await this.audit.record(tx, {
        action: 'payroll.item-added',
        entityType: 'payroll-run',
        entityId: runId,
        after: {
          employee: payroll.employeeName,
          type: dto.type,
          name: dto.name,
          amount: dto.amount,
        },
      });
      return this.load(tx, runId);
    });
  }

  removeItem(runId: string, payrollId: string, itemId: string): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const period = await this.lockRun(tx, runId, 'DRAFT');
      const payroll = await this.findPayroll(tx, runId, payrollId);
      const item = payroll.items.find((i) => i.id === itemId);
      if (!item) throw new NotFoundException('Payroll line not found');
      if (!item.isManual) {
        throw businessRule('NOT_MANUAL', 'Only lines added by hand can be removed');
      }
      await tx.payrollItem.delete({ where: { id: itemId } });
      await this.calculate(tx, period);
      await this.audit.record(tx, {
        action: 'payroll.item-removed',
        entityType: 'payroll-run',
        entityId: runId,
        before: { employee: payroll.employeeName, name: item.name, amount: money(item.amount) },
      });
      return this.load(tx, runId);
    });
  }

  remove(id: string): Promise<void> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const period = await this.lockRun(tx, id, 'DRAFT');
      await tx.payrollPeriod.delete({ where: { id } });
      await this.audit.record(tx, {
        action: 'payroll.deleted',
        entityType: 'payroll-run',
        entityId: id,
        before: { name: period.name, totalNet: money(period.totalNet) },
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Approval and lock
  // ---------------------------------------------------------------------------

  approve(id: string): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const period = await this.lockRun(tx, id, 'DRAFT');
      const stored = await tx.payroll.findMany({
        where: { tenantId: period.tenantId, periodId: id },
        include: PAYROLL_INCLUDE,
      });
      if (!stored.length) throw businessRule('EMPTY_PAYROLL', 'There is nobody to pay in this run');
      // Approve exactly what was reviewed: the figures must match the data now.
      const planned = await this.plan(tx, period, stored);
      if (!matches(planned, stored)) {
        throw conflict(
          'PAYROLL_CHANGED',
          'Sales, salaries or advances changed since this payroll was calculated. Recalculate and review it again.',
        );
      }
      const negative = stored.filter((p) => p.netPay.isNegative());
      if (negative.length) {
        throw businessRule(
          'NEGATIVE_NET_PAY',
          `Net pay is below zero for ${negative.map((p) => p.employeeName).join(', ')}. Add an earning or remove a deduction.`,
        );
      }
      const principal = RequestContext.requirePrincipal();
      await tx.payrollPeriod.update({
        where: { id },
        data: {
          status: 'APPROVED',
          approvedAt: new Date(),
          approvedById: principal.userId,
          approvedByName: principal.fullName,
        },
      });
      await this.audit.record(tx, {
        action: 'payroll.approved',
        entityType: 'payroll-run',
        entityId: id,
        after: {
          name: period.name,
          employees: stored.length,
          totalGross: money(period.totalGross),
          totalNet: money(period.totalNet),
          totalEmployer: money(period.totalEmployer),
        },
      });
      return this.load(tx, id);
    });
  }

  reopen(id: string): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const period = await this.lockRun(tx, id, 'APPROVED');
      await tx.payrollPeriod.update({
        where: { id },
        data: { status: 'DRAFT', approvedAt: null, approvedById: null, approvedByName: null },
      });
      await this.audit.record(tx, {
        action: 'payroll.reopened',
        entityType: 'payroll-run',
        entityId: id,
        before: { status: 'APPROVED', approvedBy: period.approvedByName },
        after: { status: 'DRAFT' },
      });
      return this.load(tx, id);
    });
  }

  /** Final: pays out the commissions and tips, books advance recoveries. */
  lock(id: string): Promise<PayrollRunResponseDto> {
    assertAllBranches();
    return this.prisma.withCurrentTenant(async (tx) => {
      const period = await this.lockRun(tx, id, 'APPROVED');
      const payrolls = await tx.payroll.findMany({
        where: { tenantId: period.tenantId, periodId: id },
        include: PAYROLL_INCLUDE,
      });
      await this.commissions.settle(
        tx,
        fromDateColumn(period.endDate),
        payrolls.map((p) => ({
          payrollId: p.id,
          employeeId: p.employeeId,
          commission: money(p.commissionTotal),
          tips: money(p.tipTotal),
        })),
      );
      await this.setup.recover(
        tx,
        payrolls.flatMap((p) =>
          p.items.flatMap((i) =>
            i.advanceId ? [{ advanceId: i.advanceId, amount: money(i.amount) }] : [],
          ),
        ),
      );
      const principal = RequestContext.requirePrincipal();
      await tx.payrollPeriod.update({
        where: { id },
        data: {
          status: 'LOCKED',
          lockedAt: new Date(),
          lockedById: principal.userId,
          lockedByName: principal.fullName,
        },
      });
      await this.audit.record(tx, {
        action: 'payroll.locked',
        entityType: 'payroll-run',
        entityId: id,
        after: {
          name: period.name,
          employees: payrolls.length,
          totalNet: money(period.totalNet),
          commissions: sumMoney(payrolls.map((p) => money(p.commissionTotal))),
          tips: sumMoney(payrolls.map((p) => money(p.tipTotal))),
        },
      });
      return this.load(tx, id);
    });
  }

  // ---------------------------------------------------------------------------
  // Calculation
  // ---------------------------------------------------------------------------

  /**
   * Who is paid and what: active staff with a salary structure, and anyone
   * (former staff included) with unpaid commission or tips, or with lines
   * added by hand to this run.
   */
  private async plan(
    tx: Tx,
    period: PayrollPeriod,
    existing: readonly PayrollRow[],
  ): Promise<Planned[]> {
    const end = fromDateColumn(period.endDate);
    const setup = await this.setup.forPayroll(tx, end);
    const unpaid = await this.commissions.unsettled(tx, end);
    const manual = new Map(existing.map((p) => [p.employeeId, p.items.filter((i) => i.isManual)]));

    const staff = new Map((await this.employees.directory(tx)).map((e) => [e.id, e]));
    const ids = new Set<string>();
    for (const e of staff.values())
      if (e.status === 'ACTIVE' && setup.structures.has(e.id)) ids.add(e.id);
    for (const [employeeId, pay] of unpaid) {
      if (pay.commission !== ZERO || pay.tips !== ZERO) ids.add(employeeId);
    }
    for (const [employeeId, items] of manual) if (items.length) ids.add(employeeId);
    const missing = [...ids].filter((id) => !staff.has(id));
    for (const e of await this.employees.directory(tx, missing)) staff.set(e.id, e);

    return [...ids]
      .map((employeeId) => {
        const employee = staff.get(employeeId)!;
        const structure = setup.structures.get(employeeId) ?? null;
        const pay = unpaid.get(employeeId) ?? { commission: ZERO, tips: ZERO };
        const basicSalary =
          structure && employee.status === 'ACTIVE' ? money(structure.basicSalary) : ZERO;
        const result = computePayslip({
          basicSalary,
          structureItems:
            structure && employee.status === 'ACTIVE'
              ? structure.items.map((i) => ({
                  type: i.type,
                  name: i.name,
                  amount: money(i.amount),
                  statutory: i.statutory,
                }))
              : [],
          commission: pay.commission,
          tips: pay.tips,
          manualItems: (manual.get(employeeId) ?? []).map((i) => ({
            id: i.id,
            type: i.type === 'DEDUCTION' ? ('DEDUCTION' as const) : ('EARNING' as const),
            name: i.name,
            amount: money(i.amount),
            statutory: i.statutory,
          })),
          statutoryApplies: structure?.statutoryApplies ?? true,
          contributions: setup.contributions,
          advances: setup.advances.get(employeeId) ?? [],
        });
        return { employee, basicSalary, pay, result };
      })
      .sort((a, b) => a.employee.fullName.localeCompare(b.employee.fullName));
  }

  /** (Re)writes every payroll of a draft run and the run's totals. */
  private async calculate(tx: Tx, period: PayrollPeriod): Promise<void> {
    const tenantId = period.tenantId;
    const existing = await tx.payroll.findMany({
      where: { tenantId, periodId: period.id },
      include: PAYROLL_INCLUDE,
    });
    const planned = await this.plan(tx, period, existing);
    const keep = new Set(planned.map((p) => p.employee.id));
    const gone = existing.filter((p) => !keep.has(p.employeeId)).map((p) => p.id);
    if (gone.length) await tx.payroll.deleteMany({ where: { tenantId, id: { in: gone } } });

    for (const plan of planned) {
      const { employee, result } = plan;
      const figures = {
        employeeName: employee.fullName,
        jobTitle: employee.jobTitle,
        branchId: employee.branchId,
        basicSalary: plan.basicSalary,
        commissionTotal: plan.pay.commission,
        tipTotal: plan.pay.tips,
        grossPay: result.grossPay,
        totalDeductions: result.totalDeductions,
        employerContributions: result.employerContributions,
        netPay: result.netPay,
      };
      const current = existing.find((p) => p.employeeId === employee.id);
      const payroll = current
        ? await tx.payroll.update({ where: { id: current.id }, data: figures })
        : await tx.payroll.create({
            data: { tenantId, periodId: period.id, employeeId: employee.id, ...figures },
          });
      await tx.payrollItem.deleteMany({
        where: { tenantId, payrollId: payroll.id, isManual: false },
      });
      const computed = result.lines.filter((l) => !l.manualItemId);
      if (computed.length) {
        await tx.payrollItem.createMany({
          data: computed.map((l, index) => ({
            tenantId,
            payrollId: payroll.id,
            type: l.type,
            category: l.category,
            name: l.name,
            amount: l.amount,
            rate: l.rate,
            baseAmount: l.baseAmount,
            contributionRuleId: l.contributionRuleId,
            advanceId: l.advanceId,
            statutory: l.statutory,
            sortOrder: index,
          })),
        });
      }
    }
    const total = (pick: (p: Planned) => string) => sumMoney(planned.map(pick));
    await tx.payrollPeriod.update({
      where: { id: period.id },
      data: {
        totalGross: total((p) => p.result.grossPay),
        totalDeductions: total((p) => p.result.totalDeductions),
        totalNet: total((p) => p.result.netPay),
        totalEmployer: total((p) => p.result.employerContributions),
        calculatedAt: new Date(),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** Locks a run for a change; 404 if unknown, 409 if not in `status`. */
  private async lockRun(
    tx: Tx,
    id: string,
    status: PayrollPeriod['status'],
  ): Promise<PayrollPeriod> {
    const tenantId = RequestContext.requireTenantId();
    await tx.$queryRaw`SELECT id FROM payroll_periods
      WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    const period = await tx.payrollPeriod.findFirst({ where: { id, tenantId } });
    if (!period) throw new NotFoundException('Payroll run not found');
    if (period.status !== status) {
      const reason = {
        DRAFT: 'PAYROLL_NOT_DRAFT',
        APPROVED: 'PAYROLL_NOT_APPROVED',
        LOCKED: 'PAYROLL_NOT_LOCKED',
      }[status];
      throw conflict(
        reason,
        period.status === 'LOCKED'
          ? 'This payroll is locked and cannot change'
          : `This payroll is ${period.status.toLowerCase()}`,
      );
    }
    return period;
  }

  private async findPayroll(tx: Tx, runId: string, payrollId: string): Promise<PayrollRow> {
    const row = await tx.payroll.findFirst({
      where: { id: payrollId, periodId: runId, tenantId: RequestContext.requireTenantId() },
      include: PAYROLL_INCLUDE,
    });
    if (!row) throw new NotFoundException('Payroll not found');
    return row;
  }

  private async load(tx: Tx, id: string): Promise<PayrollRunResponseDto> {
    const tenantId = RequestContext.requireTenantId();
    const period = await tx.payrollPeriod.findFirst({
      where: { id, tenantId },
      include: { _count: { select: { payrolls: true } } },
    });
    if (!period) throw new NotFoundException('Payroll run not found');
    const payrolls = await tx.payroll.findMany({
      where: { tenantId, periodId: id },
      include: PAYROLL_INCLUDE,
      orderBy: { employeeName: 'asc' },
    });
    return { ...toRunSummaryDto(period), payrolls: payrolls.map(toPayrollDto) };
  }
}

/** Whether stored payrolls equal what the data gives now (same people, same figures). */
function matches(planned: readonly Planned[], stored: readonly PayrollRow[]): boolean {
  if (planned.length !== stored.length) return false;
  return planned.every((plan) => {
    const row = stored.find((p) => p.employeeId === plan.employee.id);
    return (
      row !== undefined &&
      money(row.commissionTotal) === plan.pay.commission &&
      money(row.tipTotal) === plan.pay.tips &&
      money(row.grossPay) === plan.result.grossPay &&
      money(row.totalDeductions) === plan.result.totalDeductions &&
      money(row.employerContributions) === plan.result.employerContributions &&
      money(row.netPay) === plan.result.netPay
    );
  });
}

function toRunSummaryDto(row: RunRow): PayrollRunSummaryResponseDto {
  return {
    id: row.id,
    name: row.name,
    startDate: fromDateColumn(row.startDate),
    endDate: fromDateColumn(row.endDate),
    status: row.status,
    currencyCode: row.currencyCode,
    employeeCount: row._count.payrolls,
    totalGross: money(row.totalGross),
    totalDeductions: money(row.totalDeductions),
    totalNet: money(row.totalNet),
    totalEmployer: money(row.totalEmployer),
    calculatedAt: row.calculatedAt.toISOString(),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedBy: row.approvedByName,
    lockedAt: row.lockedAt?.toISOString() ?? null,
    lockedBy: row.lockedByName,
    createdAt: row.createdAt.toISOString(),
  };
}

function toPayrollDto(row: PayrollRow): PayrollResponseDto {
  const order = { EARNING: 0, DEDUCTION: 1, EMPLOYER_CONTRIBUTION: 2 } as const;
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    jobTitle: row.jobTitle,
    branchId: row.branchId,
    basicSalary: money(row.basicSalary),
    commissionTotal: money(row.commissionTotal),
    tipTotal: money(row.tipTotal),
    grossPay: money(row.grossPay),
    totalDeductions: money(row.totalDeductions),
    employerContributions: money(row.employerContributions),
    netPay: money(row.netPay),
    items: [...row.items]
      .sort((a, b) => order[a.type] - order[b.type] || a.sortOrder - b.sortOrder)
      .map((i) => ({
        id: i.id,
        type: i.type,
        category: i.category,
        name: i.name,
        amount: money(i.amount),
        rate: i.rate?.toFixed(4) ?? null,
        baseAmount: i.baseAmount ? money(i.baseAmount) : null,
        advanceId: i.advanceId,
        isManual: i.isManual,
        statutory: i.statutory,
      })),
  };
}
