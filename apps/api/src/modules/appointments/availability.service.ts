import { Injectable } from '@nestjs/common';
import { type Interval, isoWeekday, localDayInterval, zonedTimeToUtc } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { BranchScheduleService, type OpeningTimes } from '../branches/branch-schedule.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { EmployeesService } from '../employees/employees.service.js';
import { ResourcesService } from '../services/resources.service.js';
import { ServicesService } from '../services/services.service.js';
import { findSlots } from './availability-engine.js';
import type { AvailabilityQueryDto, AvailabilitySlotDto } from './dto/appointment.dto.js';

type Tx = Prisma.TransactionClient;

/** Calendar grid and slot step (docs/12 Calendar: 15-minute grid). */
export const SLOT_STEP_MINUTES = 15;

/** When a branch takes bookings on `date`: opening hours minus closures. */
export function openWindows(opening: OpeningTimes, date: string): Interval[] {
  if (opening.closedDates.has(date)) return [];
  if (!opening.hours.length) return [localDayInterval(date, opening.timezone)];
  const weekday = isoWeekday(date);
  return opening.hours
    .filter((h) => h.weekday === weekday)
    .map((h) => ({
      start: zonedTimeToUtc(date, h.openMinute, opening.timezone),
      end: zonedTimeToUtc(date, h.closeMinute, opening.timezone),
    }));
}

/**
 * Loads opening hours, rosters, leave, existing bookings and resources for a
 * branch day and asks the availability engine for start times.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branches: BranchesService,
    private readonly schedule: BranchScheduleService,
    private readonly employees: EmployeesService,
    private readonly services: ServicesService,
    private readonly resources: ResourcesService,
  ) {}

  search(query: AvailabilityQueryDto): Promise<AvailabilitySlotDto[]> {
    return this.prisma.withCurrentTenant((tx) => this.slots(tx, query));
  }

  /**
   * Start times for `query` inside the caller's transaction. `notBefore`
   * (default now) is the earliest start: the public booking page passes its
   * lead time.
   */
  async slots(
    tx: Tx,
    query: AvailabilityQueryDto,
    options: { notBefore?: Date; limit?: number } = {},
  ): Promise<AvailabilitySlotDto[]> {
    const branch = await this.branches.requireAccessible(tx, query.branchId);
    const timeZone = branch.effectiveTimezone;
    const opening = await this.schedule.openingTimes(tx, branch.id, query.date, query.date);
    const open = openWindows(opening, query.date);
    if (!open.length) return [];

    const catalogue = await this.services.forBooking(
      tx,
      branch.id,
      query.items.map((i) => i.serviceId),
    );
    const staff = await this.employees.staffSchedule(tx, {
      branchId: branch.id,
      timeZone,
      fromDate: query.date,
      toDate: query.date,
      bookableOnly: true,
    });
    const resources = await this.resources.activeAtBranch(tx, branch.id);
    const day = localDayInterval(query.date, timeZone);
    const busy = await this.busyLines(
      tx,
      day,
      staff.map((s) => s.id),
      resources.map((r) => r.id),
    );

    const slots = findSlots({
      open,
      stepMinutes: SLOT_STEP_MINUTES,
      notBefore: options.notBefore ?? new Date(),
      ...(options.limit ? { limit: options.limit } : {}),
      staff: staff.map((s) => ({
        id: s.id,
        serviceIds: s.serviceIds,
        working: s.days[0]?.working ?? [],
        busy: busy.filter((b) => b.employeeId === s.id),
      })),
      resources: resources.map((r) => ({
        id: r.id,
        busy: busy.filter((b) => b.resourceId === r.id),
      })),
      items: query.items.map((item) => {
        const service = catalogue.get(item.serviceId)!;
        return {
          serviceId: item.serviceId,
          employeeId: item.employeeId ?? null,
          durationMinutes: service.durationMinutes,
          resourceIds: service.resourceIds,
        };
      }),
    });
    return slots.map((slot) => ({
      startsAt: slot.start.toISOString(),
      endsAt: slot.end.toISOString(),
      items: slot.items.map((p) => ({
        serviceId: p.serviceId,
        employeeId: p.employeeId,
        resourceId: p.resourceId,
        startsAt: p.start.toISOString(),
        endsAt: p.end.toISOString(),
      })),
    }));
  }

  /** Lines that block time for these people or resources (at any branch) within `range`. */
  async busyLines(
    tx: Tx,
    range: Interval,
    employeeIds: readonly string[],
    resourceIds: readonly string[],
    excludeAppointmentId?: string,
  ): Promise<(Interval & { employeeId: string; resourceId: string | null })[]> {
    if (!employeeIds.length && !resourceIds.length) return [];
    const rows = await tx.appointmentLine.findMany({
      where: {
        tenantId: RequestContext.requireTenantId(),
        blocksTime: true,
        startsAt: { lt: range.end },
        endsAt: { gt: range.start },
        OR: [
          ...(employeeIds.length ? [{ employeeId: { in: [...employeeIds] } }] : []),
          ...(resourceIds.length ? [{ resourceId: { in: [...resourceIds] } }] : []),
        ],
        ...(excludeAppointmentId ? { appointmentId: { not: excludeAppointmentId } } : {}),
      },
      select: { employeeId: true, resourceId: true, startsAt: true, endsAt: true },
    });
    return rows.map((r) => ({
      employeeId: r.employeeId,
      resourceId: r.resourceId,
      start: r.startsAt,
      end: r.endsAt,
    }));
  }

  /** Opening windows on a local date (for validating a booking). */
  async openOn(
    tx: Tx,
    branchId: string,
    date: string,
  ): Promise<{ open: Interval[]; closed: boolean }> {
    const opening = await this.schedule.openingTimes(tx, branchId, date, date);
    return { open: openWindows(opening, date), closed: opening.closedDates.has(date) };
  }
}
