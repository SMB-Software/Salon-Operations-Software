import { Injectable, NotFoundException } from '@nestjs/common';
import { addDays, daysBetween, type Interval, localDayInterval } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { ServicesService } from '../services/services.service.js';
import { MembersService } from '../users/members.service.js';
import type {
  CreateEmployeeDto,
  EmployeeResponseDto,
  ListEmployeesQuery,
  UpdateEmployeeDto,
} from './dto/employee.dto.js';
import { type WorkingDay, workingDay } from './roster.js';

type Tx = Prisma.TransactionClient;

const WITH_SKILLS = {
  services: { select: { serviceId: true }, orderBy: { serviceId: 'asc' } },
} as const satisfies Prisma.EmployeeInclude;

type EmployeeWithSkills = Prisma.EmployeeGetPayload<{ include: typeof WITH_SKILLS }>;

/** An employee who can work at a branch, with working time per local date. */
export interface StaffSchedule {
  id: string;
  fullName: string;
  branchId: string;
  userId: string | null;
  bookable: boolean;
  sortOrder: number;
  /** Services they perform; empty = any service. */
  serviceIds: ReadonlySet<string>;
  days: WorkingDay[];
}

/**
 * Lets modules that schedule staff (appointments) veto deleting an employee
 * who still has future work, without this module depending on them.
 */
export interface EmployeeRemovalGuard {
  /** Throws (422) when the employee can't be removed yet. */
  assertCanRemove(tx: Tx, employeeId: string): Promise<void>;
}

/** A staff member as compensation sees them. */
export interface StaffDirectoryEntry {
  id: string;
  fullName: string;
  jobTitle: string | null;
  branchId: string;
  userId: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  deletedAt: Date | null;
}

/** Longest range a roster or calendar query may cover. */
export const MAX_RANGE_DAYS = 31;

/**
 * Staff profiles and skills (BR-O3). An employee may have a login (a member
 * of the business) or not. Employees are soft-deleted; leaving staff are set
 * INACTIVE so their history stays readable.
 */
@Injectable()
export class EmployeesService {
  private readonly removalGuards: EmployeeRemovalGuard[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly services: ServicesService,
    private readonly members: MembersService,
  ) {}

  registerRemovalGuard(guard: EmployeeRemovalGuard): void {
    this.removalGuards.push(guard);
  }

  list(query: ListEmployeesQuery): Promise<PaginatedResult<EmployeeResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      const where: Prisma.EmployeeWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        deletedAt: null,
        ...(allowed ? { branchId: { in: [...allowed] } } : {}),
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? {
              OR: [
                { fullName: { contains: query.search, mode: 'insensitive' } },
                { jobTitle: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const rows = await tx.employee.findMany({
        where,
        include: WITH_SKILLS,
        orderBy: [{ [query.sort]: query.order }, { fullName: 'asc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.employee.count({ where });
      return PaginatedResult.of(rows.map(toEmployeeDto), total, query);
    });
  }

  get(id: string): Promise<EmployeeResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toEmployeeDto(await this.find(tx, id)));
  }

  create(dto: CreateEmployeeDto): Promise<EmployeeResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const { serviceIds, hiredOn, ...fields } = dto;
      await this.branches.requireAccessible(tx, dto.branchId);
      RequestContext.assertBranchAccess(dto.branchId);
      if (dto.userId) await this.assertMember(tx, dto.userId);
      const employee = await this.write(() =>
        tx.employee.create({
          data: { ...fields, tenantId, hiredOn: hiredOn ? dateColumn(hiredOn) : null },
        }),
      );
      if (serviceIds?.length) await this.replaceSkills(tx, employee.id, serviceIds);
      await this.audit.record(tx, {
        action: 'employee.created',
        entityType: 'employee',
        entityId: employee.id,
        after: {
          fullName: employee.fullName,
          branchId: employee.branchId,
          userId: employee.userId,
        },
      });
      return toEmployeeDto(await this.find(tx, employee.id));
    });
  }

  update(id: string, dto: UpdateEmployeeDto): Promise<EmployeeResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      RequestContext.assertBranchAccess(before.branchId);
      const { serviceIds, hiredOn, ...fields } = dto;
      if (fields.branchId && fields.branchId !== before.branchId) {
        await this.branches.requireAccessible(tx, fields.branchId);
        RequestContext.assertBranchAccess(fields.branchId);
      }
      if (fields.userId && fields.userId !== before.userId)
        await this.assertMember(tx, fields.userId);
      const data = {
        ...fields,
        ...(hiredOn !== undefined ? { hiredOn: hiredOn ? dateColumn(hiredOn) : null } : {}),
      };
      await this.write(() => tx.employee.update({ where: { id }, data }));
      if (serviceIds !== undefined) await this.replaceSkills(tx, id, serviceIds);
      const after = await this.find(tx, id);
      const diff = diffSnapshots(
        { ...before, serviceIds: before.services.map((s) => s.serviceId) },
        {
          ...data,
          ...(serviceIds !== undefined
            ? { serviceIds: after.services.map((s) => s.serviceId) }
            : {}),
        },
      );
      if (diff) {
        await this.audit.record(tx, {
          action: 'employee.updated',
          entityType: 'employee',
          entityId: id,
          ...diff,
        });
      }
      return toEmployeeDto(after);
    });
  }

  /** Soft delete. Past appointments keep the employee. */
  remove(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.find(tx, id);
      RequestContext.assertBranchAccess(employee.branchId);
      // Modules that book staff refuse removals that would orphan future work.
      for (const guard of this.removalGuards) await guard.assertCanRemove(tx, id);
      await tx.employee.update({
        where: { id },
        data: { deletedAt: new Date(), status: 'INACTIVE', userId: null },
      });
      await this.audit.record(tx, {
        action: 'employee.deleted',
        entityType: 'employee',
        entityId: id,
        before: { fullName: employee.fullName },
      });
    });
  }

  /**
   * Active employees who can work at `branchId` (home branch, or a roster
   * rule there), with their working time on each local date from `fromDate`
   * to `toDate` inclusive.
   */
  async staffSchedule(
    tx: Tx,
    options: {
      branchId: string;
      timeZone: string;
      fromDate: string;
      toDate: string;
      bookableOnly?: boolean;
      employeeIds?: readonly string[];
    },
  ): Promise<StaffSchedule[]> {
    const tenantId = RequestContext.requireTenantId();
    const { branchId, timeZone, fromDate, toDate } = options;
    const span = daysBetween(fromDate, toDate);
    if (span < 0 || span >= MAX_RANGE_DAYS) {
      throw businessRule('RANGE_TOO_LONG', `Choose at most ${MAX_RANGE_DAYS} days`);
    }
    const employees = await tx.employee.findMany({
      where: {
        tenantId,
        deletedAt: null,
        status: 'ACTIVE',
        ...(options.bookableOnly ? { bookable: true } : {}),
        ...(options.employeeIds ? { id: { in: [...options.employeeIds] } } : {}),
        OR: [{ branchId }, { shifts: { some: { branchId } } }],
      },
      include: WITH_SKILLS,
      orderBy: [{ sortOrder: 'asc' }, { fullName: 'asc' }, { id: 'asc' }],
    });
    if (!employees.length) return [];
    const ids = employees.map((e) => e.id);
    const range = {
      start: localDayInterval(fromDate, timeZone).start,
      end: localDayInterval(toDate, timeZone).end,
    };
    const rules = await tx.employeeShift.findMany({
      where: {
        tenantId,
        employeeId: { in: ids },
        OR: [
          { weekday: { not: null } },
          { date: { gte: dateColumn(fromDate), lte: dateColumn(toDate) } },
        ],
      },
    });
    const leaves = await tx.employeeLeave.findMany({
      where: {
        tenantId,
        employeeId: { in: ids },
        cancelledAt: null,
        startsAt: { lt: range.end },
        endsAt: { gt: range.start },
      },
    });
    const dates = Array.from({ length: span + 1 }, (_, i) => addDays(fromDate, i));
    return employees.map((employee) => {
      const own = rules
        .filter((r) => r.employeeId === employee.id)
        .map((r) => ({
          branchId: r.branchId,
          weekday: r.weekday,
          date: r.date ? fromDateColumn(r.date) : null,
          startMinute: r.startMinute,
          endMinute: r.endMinute,
        }));
      const leave: Interval[] = leaves
        .filter((l) => l.employeeId === employee.id)
        .map((l) => ({ start: l.startsAt, end: l.endsAt }));
      return {
        id: employee.id,
        fullName: employee.fullName,
        branchId: employee.branchId,
        userId: employee.userId,
        bookable: employee.bookable,
        sortOrder: employee.sortOrder,
        serviceIds: new Set(employee.services.map((s) => s.serviceId)),
        days: dates.map((date) => workingDay(date, branchId, timeZone, own, leave)),
      };
    });
  }

  /** Employees of a booking: active, bookable, with their skills. 422 otherwise. */
  async forBooking(
    tx: Tx,
    ids: readonly string[],
  ): Promise<Map<string, { id: string; fullName: string; serviceIds: ReadonlySet<string> }>> {
    const unique = [...new Set(ids)];
    const rows = await tx.employee.findMany({
      where: {
        id: { in: unique },
        tenantId: RequestContext.requireTenantId(),
        deletedAt: null,
        status: 'ACTIVE',
        bookable: true,
      },
      include: WITH_SKILLS,
    });
    if (rows.length !== unique.length) {
      throw businessRule(
        'UNKNOWN_EMPLOYEE',
        'One or more staff members are not available for booking',
      );
    }
    return new Map(
      rows.map((e) => [
        e.id,
        { id: e.id, fullName: e.fullName, serviceIds: new Set(e.services.map((s) => s.serviceId)) },
      ]),
    );
  }

  /** The employee profile linked to a login in the current business, if any. */
  findByUser(tx: Tx, userId: string): Promise<{ id: string } | null> {
    return tx.employee.findFirst({
      where: { tenantId: RequestContext.requireTenantId(), userId, deletedAt: null },
      select: { id: true },
    });
  }

  /**
   * Staff for compensation (commissions, payroll): by id, deleted profiles
   * included (their history still needs a name); without ids, every live
   * profile, active or not. Ignores branch access: callers scope by branch.
   */
  directory(tx: Tx, ids?: readonly string[]): Promise<StaffDirectoryEntry[]> {
    return tx.employee.findMany({
      where: {
        tenantId: RequestContext.requireTenantId(),
        ...(ids ? { id: { in: [...new Set(ids)] } } : { deletedAt: null }),
      },
      select: {
        id: true,
        fullName: true,
        jobTitle: true,
        branchId: true,
        userId: true,
        status: true,
        deletedAt: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { fullName: 'asc' }],
    });
  }

  /**
   * Names of staff members credited at checkout (services performed, tips),
   * active or not. 422 UNKNOWN_EMPLOYEE when any id isn't a live profile.
   */
  async namesFor(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await tx.employee.findMany({
      where: { id: { in: unique }, tenantId: RequestContext.requireTenantId(), deletedAt: null },
      select: { id: true, fullName: true },
    });
    if (rows.length !== unique.length) {
      throw businessRule('UNKNOWN_EMPLOYEE', 'One or more staff members do not exist');
    }
    return new Map(rows.map((r) => [r.id, r.fullName]));
  }

  /** 404 for unknown, deleted, other-tenant and inaccessible employees alike. */
  async find(tx: Tx, id: string): Promise<EmployeeWithSkills> {
    const employee = await tx.employee.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), deletedAt: null },
      include: WITH_SKILLS,
    });
    if (!employee || !RequestContext.canAccessBranch(employee.branchId)) {
      throw new NotFoundException('Staff member not found');
    }
    return employee;
  }

  private async replaceSkills(tx: Tx, employeeId: string, serviceIds: string[]): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    await this.services.assertExist(tx, serviceIds);
    await tx.employeeService.deleteMany({ where: { tenantId, employeeId } });
    if (serviceIds.length) {
      await tx.employeeService.createMany({
        data: [...new Set(serviceIds)].map((serviceId) => ({ tenantId, employeeId, serviceId })),
      });
    }
  }

  private async assertMember(tx: Tx, userId: string): Promise<void> {
    try {
      await this.members.find(tx, userId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw businessRule('UNKNOWN_MEMBER', 'This person is not a member of the business');
      }
      throw error;
    }
  }

  private async write<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict(
          'LOGIN_ALREADY_LINKED',
          'This login is already linked to another staff member',
        );
      }
      throw error;
    }
  }
}

export function toEmployeeDto(employee: EmployeeWithSkills): EmployeeResponseDto {
  return {
    id: employee.id,
    fullName: employee.fullName,
    branchId: employee.branchId,
    jobTitle: employee.jobTitle,
    phone: employee.phone,
    email: employee.email,
    userId: employee.userId,
    status: employee.status,
    bookable: employee.bookable,
    hiredOn: employee.hiredOn ? fromDateColumn(employee.hiredOn) : null,
    sortOrder: employee.sortOrder,
    serviceIds: employee.services.map((s) => s.serviceId),
    createdAt: employee.createdAt.toISOString(),
    updatedAt: employee.updatedAt.toISOString(),
  };
}
