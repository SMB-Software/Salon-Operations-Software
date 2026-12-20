import { Injectable } from '@nestjs/common';
import { localDayInterval } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  AttendanceResponseDto,
  ClockInDto,
  ClockOutDto,
  ListAttendanceQuery,
} from './dto/employee.dto.js';
import { EmployeesService } from './employees.service.js';

/**
 * Clock-in / clock-out recorded at the front desk. One open record per
 * employee (a partial unique index). Times are taken from the server clock,
 * never from the client.
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly branches: BranchesService,
  ) {}

  list(query: ListAttendanceQuery): Promise<AttendanceResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, query.branchId);
      const day = localDayInterval(query.date, branch.effectiveTimezone);
      const rows = await tx.employeeAttendance.findMany({
        where: {
          tenantId: branch.tenantId,
          branchId: query.branchId,
          clockInAt: { lt: day.end },
          OR: [{ clockOutAt: null }, { clockOutAt: { gt: day.start } }],
        },
        include: { employee: { select: { fullName: true } } },
        orderBy: [{ clockInAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map((r) => toAttendanceDto(r, r.employee.fullName));
    });
  }

  clockIn(dto: ClockInDto): Promise<AttendanceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, dto.employeeId);
      await this.branches.requireAccessible(tx, dto.branchId);
      RequestContext.assertBranchAccess(dto.branchId);
      if (employee.status !== 'ACTIVE') {
        throw businessRule('EMPLOYEE_INACTIVE', 'This staff member is inactive');
      }
      try {
        const record = await tx.employeeAttendance.create({
          data: {
            tenantId: employee.tenantId,
            employeeId: employee.id,
            branchId: dto.branchId,
            clockInAt: new Date(),
            note: dto.note ?? null,
            recordedById: RequestContext.requirePrincipal().userId,
          },
        });
        await this.audit.record(tx, {
          action: 'attendance.clocked-in',
          entityType: 'employee',
          entityId: employee.id,
          after: { branchId: dto.branchId, at: record.clockInAt },
        });
        return toAttendanceDto(record, employee.fullName);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict('ALREADY_CLOCKED_IN', 'This person is already clocked in');
        }
        throw error;
      }
    });
  }

  clockOut(dto: ClockOutDto): Promise<AttendanceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const employee = await this.employees.find(tx, dto.employeeId);
      const open = await tx.employeeAttendance.findFirst({
        where: { tenantId: employee.tenantId, employeeId: employee.id, clockOutAt: null },
      });
      if (!open) throw conflict('NOT_CLOCKED_IN', 'This person is not clocked in');
      RequestContext.assertBranchAccess(open.branchId);
      const record = await tx.employeeAttendance.update({
        where: { id: open.id },
        data: {
          clockOutAt: new Date(),
          ...(dto.note ? { note: dto.note } : {}),
        },
      });
      await this.audit.record(tx, {
        action: 'attendance.clocked-out',
        entityType: 'employee',
        entityId: employee.id,
        after: { branchId: record.branchId, at: record.clockOutAt },
      });
      return toAttendanceDto(record, employee.fullName);
    });
  }
}

function toAttendanceDto(
  record: {
    id: string;
    employeeId: string;
    branchId: string;
    clockInAt: Date;
    clockOutAt: Date | null;
    note: string | null;
  },
  employeeName: string,
): AttendanceResponseDto {
  return {
    id: record.id,
    employeeId: record.employeeId,
    employeeName,
    branchId: record.branchId,
    clockInAt: record.clockInAt.toISOString(),
    clockOutAt: record.clockOutAt?.toISOString() ?? null,
    note: record.note,
  };
}
