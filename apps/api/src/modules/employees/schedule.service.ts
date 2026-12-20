import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isLocalDate, localDate } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { EmployeeLeave, EmployeeShift, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  CreateLeaveDto,
  LeaveResponseDto,
  ListLeaveQuery,
  RosterEntryDto,
  RosterQuery,
  SetDatedScheduleDto,
  SetWeeklyScheduleDto,
  ShiftRuleResponseDto,
  ShiftTimeDto,
} from './dto/employee.dto.js';
import { EmployeesService } from './employees.service.js';
import { overlappingRules } from './roster.js';

type Tx = Prisma.TransactionClient;

/** Longest single leave entry (a sabbatical is several entries). */
const MAX_LEAVE_DAYS = 120;

/**
 * Rosters (weekly and dated shift rules) and leave. The rules are explained
 * in roster.ts; this service validates and stores them, and builds the
 * roster view (working time per person per day at a branch).
 */
@Injectable()
export class ScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly branches: BranchesService,
  ) {}

  /** Weekly rules and dated rules from today on. */
  rules(employeeId: string): Promise<ShiftRuleResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.employees.find(tx, employeeId);
      return this.loadRules(tx, employeeId);
    });
  }

  setWeekly(employeeId: string, dto: SetWeeklyScheduleDto): Promise<ShiftRuleResponseDto[]> {
    for (let weekday = 1; weekday <= 7; weekday++) {
      this.assertValidDay(dto.shifts.filter((s) => s.weekday === weekday));
    }
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, employeeId);
      RequestContext.assertBranchAccess(employee.branchId);
      await this.assertBranches(tx, dto.shifts);
      const tenantId = employee.tenantId;
      const before = await tx.employeeShift.findMany({
        where: { tenantId, employeeId, weekday: { not: null } },
      });
      await tx.employeeShift.deleteMany({
        where: { tenantId, employeeId, weekday: { not: null } },
      });
      if (dto.shifts.length) {
        await tx.employeeShift.createMany({
          data: dto.shifts.map((s) => ({ ...s, tenantId, employeeId })),
        });
      }
      await this.audit.record(tx, {
        action: 'employee.roster-changed',
        entityType: 'employee',
        entityId: employeeId,
        before: { weekly: before.map(ruleSnapshot) },
        after: { weekly: dto.shifts },
      });
      return this.loadRules(tx, employeeId);
    });
  }

  setDated(
    employeeId: string,
    date: string,
    dto: SetDatedScheduleDto,
  ): Promise<ShiftRuleResponseDto[]> {
    this.assertDate(date);
    if (!dto.shifts.length) {
      throw businessRule('NO_SHIFTS', 'Give at least one shift; record leave for a day off');
    }
    this.assertValidDay(dto.shifts);
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, employeeId);
      RequestContext.assertBranchAccess(employee.branchId);
      await this.assertBranches(tx, dto.shifts);
      const tenantId = employee.tenantId;
      await tx.employeeShift.deleteMany({
        where: { tenantId, employeeId, date: dateColumn(date) },
      });
      await tx.employeeShift.createMany({
        data: dto.shifts.map((s) => ({ ...s, tenantId, employeeId, date: dateColumn(date) })),
      });
      await this.audit.record(tx, {
        action: 'employee.roster-changed',
        entityType: 'employee',
        entityId: employeeId,
        after: { date, shifts: dto.shifts },
      });
      return this.loadRules(tx, employeeId);
    });
  }

  /** Back to the weekly pattern on `date`. */
  clearDated(employeeId: string, date: string): Promise<ShiftRuleResponseDto[]> {
    this.assertDate(date);
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, employeeId);
      RequestContext.assertBranchAccess(employee.branchId);
      const removed = await tx.employeeShift.deleteMany({
        where: { tenantId: employee.tenantId, employeeId, date: dateColumn(date) },
      });
      if (removed.count) {
        await this.audit.record(tx, {
          action: 'employee.roster-changed',
          entityType: 'employee',
          entityId: employeeId,
          after: { date, shifts: 'weekly' },
        });
      }
      return this.loadRules(tx, employeeId);
    });
  }

  /** Who works when at a branch, day by day (leave taken out). */
  roster(query: RosterQuery): Promise<RosterEntryDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, query.branchId);
      const staff = await this.employees.staffSchedule(tx, {
        branchId: query.branchId,
        timeZone: branch.effectiveTimezone,
        fromDate: query.from,
        toDate: query.to,
      });
      return staff.map((s) => ({
        employee: { id: s.id, fullName: s.fullName, branchId: s.branchId },
        days: s.days.map((d) => ({
          date: d.date,
          onLeave: d.onLeave,
          working: d.working.map((w) => ({
            startsAt: w.start.toISOString(),
            endsAt: w.end.toISOString(),
          })),
        })),
      }));
    });
  }

  leaves(employeeId: string, query: ListLeaveQuery): Promise<LeaveResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, employeeId);
      const rows = await tx.employeeLeave.findMany({
        where: {
          tenantId: employee.tenantId,
          employeeId,
          ...(query.from ? { endsAt: { gt: new Date(query.from) } } : {}),
        },
        orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      return rows.map(toLeaveDto);
    });
  }

  addLeave(employeeId: string, dto: CreateLeaveDto): Promise<LeaveResponseDto> {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (!(startsAt < endsAt)) {
      throw businessRule('INVALID_RANGE', 'Leave must end after it starts');
    }
    if (endsAt.getTime() - startsAt.getTime() > MAX_LEAVE_DAYS * 86_400_000) {
      throw businessRule('LEAVE_TOO_LONG', `Record at most ${MAX_LEAVE_DAYS} days at a time`);
    }
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, employeeId);
      RequestContext.assertBranchAccess(employee.branchId);
      const leave = await tx.employeeLeave.create({
        data: {
          tenantId: employee.tenantId,
          employeeId,
          type: dto.type,
          startsAt,
          endsAt,
          reason: dto.reason ?? null,
          createdById: RequestContext.requirePrincipal().userId,
        },
      });
      await this.audit.record(tx, {
        action: 'employee.leave-added',
        entityType: 'employee',
        entityId: employeeId,
        after: { leaveId: leave.id, type: leave.type, startsAt, endsAt },
      });
      return toLeaveDto(leave);
    });
  }

  cancelLeave(employeeId: string, leaveId: string): Promise<LeaveResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, employeeId);
      RequestContext.assertBranchAccess(employee.branchId);
      const leave = await tx.employeeLeave.findFirst({
        where: { id: leaveId, employeeId, tenantId: employee.tenantId },
      });
      if (!leave) throw new NotFoundException('Leave not found');
      if (leave.cancelledAt) return toLeaveDto(leave);
      const updated = await tx.employeeLeave.update({
        where: { id: leaveId },
        data: { cancelledAt: new Date() },
      });
      await this.audit.record(tx, {
        action: 'employee.leave-cancelled',
        entityType: 'employee',
        entityId: employeeId,
        before: { leaveId, type: leave.type, startsAt: leave.startsAt, endsAt: leave.endsAt },
      });
      return toLeaveDto(updated);
    });
  }

  private async loadRules(tx: Tx, employeeId: string): Promise<ShiftRuleResponseDto[]> {
    const tenantId = RequestContext.requireTenantId();
    const today = localDate(new Date(), RequestContext.requireTenantRegion().timezone);
    const rows = await tx.employeeShift.findMany({
      where: {
        tenantId,
        employeeId,
        OR: [{ weekday: { not: null } }, { date: { gte: dateColumn(today) } }],
      },
      orderBy: [{ date: 'asc' }, { weekday: 'asc' }, { startMinute: 'asc' }],
    });
    return rows.map(toRuleDto);
  }

  private assertValidDay(shifts: readonly ShiftTimeDto[]): void {
    if (shifts.some((s) => s.startMinute >= s.endMinute)) {
      throw businessRule('INVALID_SHIFT', 'A shift must end after it starts');
    }
    if (overlappingRules(shifts)) {
      throw businessRule('OVERLAPPING_SHIFTS', 'Shifts on the same day must not overlap');
    }
  }

  private async assertBranches(tx: Tx, shifts: readonly ShiftTimeDto[]): Promise<void> {
    const ids = [...new Set(shifts.map((s) => s.branchId))];
    await this.branches.assertBranchesExist(tx, RequestContext.requireTenantId(), ids);
    for (const id of ids) RequestContext.assertBranchAccess(id);
  }

  private assertDate(date: string): void {
    if (!isLocalDate(date)) throw new BadRequestException('date must be YYYY-MM-DD');
  }
}

function ruleSnapshot(rule: EmployeeShift) {
  return {
    weekday: rule.weekday,
    branchId: rule.branchId,
    startMinute: rule.startMinute,
    endMinute: rule.endMinute,
  };
}

function toRuleDto(rule: EmployeeShift): ShiftRuleResponseDto {
  return {
    id: rule.id,
    branchId: rule.branchId,
    weekday: rule.weekday,
    date: rule.date ? fromDateColumn(rule.date) : null,
    startMinute: rule.startMinute,
    endMinute: rule.endMinute,
  };
}

function toLeaveDto(leave: EmployeeLeave): LeaveResponseDto {
  return {
    id: leave.id,
    employeeId: leave.employeeId,
    type: leave.type,
    startsAt: leave.startsAt.toISOString(),
    endsAt: leave.endsAt.toISOString(),
    reason: leave.reason,
    cancelledAt: leave.cancelledAt?.toISOString() ?? null,
    createdAt: leave.createdAt.toISOString(),
  };
}
