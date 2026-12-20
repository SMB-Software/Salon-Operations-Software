import { Injectable, NotFoundException } from '@nestjs/common';
import { type BusinessHours, localDate } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from './branches.service.js';
import type {
  BranchClosureResponseDto,
  BranchScheduleResponseDto,
  CreateClosureDto,
  SetBusinessHoursDto,
} from './dto/branch-schedule.dto.js';

type Tx = Prisma.TransactionClient;

/** Opening hours and closures of a branch for a date range, for availability. */
export interface OpeningTimes {
  timezone: string;
  /** Empty: no hours set, so opening hours don't restrict bookings. */
  hours: BusinessHours[];
  closedDates: ReadonlySet<string>;
}

/**
 * Branch opening hours and closure days (G-2). Hours are wall-clock times in
 * the branch timezone, one interval per weekday.
 */
@Injectable()
export class BranchScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branches: BranchesService,
    private readonly audit: AuditService,
  ) {}

  get(branchId: string): Promise<BranchScheduleResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, branchId);
      const today = localDate(new Date(), branch.effectiveTimezone);
      const hours = await this.hours(tx, branchId);
      const closures = await tx.branchClosure.findMany({
        where: { tenantId: branch.tenantId, branchId, date: { gte: dateColumn(today) } },
        orderBy: { date: 'asc' },
        take: 100,
      });
      return {
        branchId,
        timezone: branch.effectiveTimezone,
        hours,
        closures: closures.map(toClosureDto),
      };
    });
  }

  setHours(branchId: string, dto: SetBusinessHoursDto): Promise<BranchScheduleResponseDto> {
    const weekdays = dto.hours.map((h) => h.weekday);
    if (new Set(weekdays).size !== weekdays.length) {
      throw businessRule('DUPLICATE_WEEKDAY', 'Give each weekday once');
    }
    if (dto.hours.some((h) => h.openMinute >= h.closeMinute)) {
      throw businessRule('INVALID_HOURS', 'Opening time must be before closing time');
    }
    return this.prisma
      .withCurrentTenant(async (tx) => {
        const branch = await this.branches.requireAccessible(tx, branchId);
        RequestContext.assertBranchAccess(branchId);
        const before = await this.hours(tx, branchId);
        await tx.branchBusinessHours.deleteMany({ where: { tenantId: branch.tenantId, branchId } });
        if (dto.hours.length) {
          await tx.branchBusinessHours.createMany({
            data: dto.hours.map((h) => ({ ...h, tenantId: branch.tenantId, branchId })),
          });
        }
        await this.audit.record(tx, {
          action: 'branch.hours-changed',
          entityType: 'branch',
          entityId: branchId,
          before: { hours: before },
          after: { hours: [...dto.hours].sort((a, b) => a.weekday - b.weekday) },
        });
      })
      .then(() => this.get(branchId));
  }

  addClosure(branchId: string, dto: CreateClosureDto): Promise<BranchClosureResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, branchId);
      RequestContext.assertBranchAccess(branchId);
      try {
        const closure = await tx.branchClosure.create({
          data: {
            tenantId: branch.tenantId,
            branchId,
            date: dateColumn(dto.date),
            reason: dto.reason ?? null,
          },
        });
        await this.audit.record(tx, {
          action: 'branch.closure-added',
          entityType: 'branch',
          entityId: branchId,
          after: { date: dto.date, reason: dto.reason ?? null },
        });
        return toClosureDto(closure);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict('CLOSURE_EXISTS', 'The branch is already closed on this date');
        }
        throw error;
      }
    });
  }

  removeClosure(branchId: string, closureId: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, branchId);
      RequestContext.assertBranchAccess(branchId);
      const closure = await tx.branchClosure.findFirst({
        where: { id: closureId, tenantId: branch.tenantId, branchId },
      });
      if (!closure) throw new NotFoundException('Closure not found');
      await tx.branchClosure.delete({ where: { id: closureId } });
      await this.audit.record(tx, {
        action: 'branch.closure-removed',
        entityType: 'branch',
        entityId: branchId,
        before: { date: fromDateColumn(closure.date), reason: closure.reason },
      });
    });
  }

  /** Opening hours and closed dates between two local dates (inclusive). */
  async openingTimes(
    tx: Tx,
    branchId: string,
    fromDate: string,
    toDate: string,
  ): Promise<OpeningTimes> {
    const branch = await this.branches.requireAccessible(tx, branchId);
    const closures = await tx.branchClosure.findMany({
      where: {
        tenantId: branch.tenantId,
        branchId,
        date: { gte: dateColumn(fromDate), lte: dateColumn(toDate) },
      },
      select: { date: true },
    });
    return {
      timezone: branch.effectiveTimezone,
      hours: await this.hours(tx, branchId),
      closedDates: new Set(closures.map((c) => fromDateColumn(c.date))),
    };
  }

  private async hours(tx: Tx, branchId: string): Promise<BusinessHours[]> {
    const rows = await tx.branchBusinessHours.findMany({
      where: { tenantId: RequestContext.requireTenantId(), branchId },
      orderBy: { weekday: 'asc' },
    });
    return rows.map((r) => ({
      weekday: r.weekday,
      openMinute: r.openMinute,
      closeMinute: r.closeMinute,
    }));
  }
}

function toClosureDto(closure: {
  id: string;
  date: Date;
  reason: string | null;
}): BranchClosureResponseDto {
  return { id: closure.id, date: fromDateColumn(closure.date), reason: closure.reason };
}
