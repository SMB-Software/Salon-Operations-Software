import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  addDays,
  type AppointmentStatus,
  BLOCKING_STATUSES,
  canTransition,
  contains,
  EDITABLE_STATUSES,
  type Interval,
  localDate,
  localDayInterval,
  overlaps,
  zonedTimeToUtc,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { isExclusionViolation } from '../../common/errors/database-errors.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Branch, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { OutboxService } from '../jobs/outbox.service.js';
import { BranchScheduleService } from '../branches/branch-schedule.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { EmployeesService } from '../employees/employees.service.js';
import { ResourcesService } from '../services/resources.service.js';
import { ServicesService } from '../services/services.service.js';
import { APPOINTMENT_EVENTS, type AppointmentEvent } from './appointments.events.js';
import {
  APPOINTMENT_INCLUDE,
  type AppointmentRow,
  toAppointmentDto,
} from './appointments.mapper.js';
import { AvailabilityService } from './availability.service.js';
import type {
  AppointmentItemDto,
  AppointmentResponseDto,
  CalendarQuery,
  CalendarResponseDto,
  CreateAppointmentDto,
  ListAppointmentsQuery,
  RescheduleAppointmentDto,
  StatusChangeResponseDto,
  UpdateAppointmentDto,
  VisitStatsResponseDto,
} from './dto/appointment.dto.js';

type Tx = Prisma.TransactionClient;
type BookingBranch = Branch & { effectiveTimezone: string };

const EMPLOYEE_OVERLAP = 'appointment_services_no_employee_overlap';
const RESOURCE_OVERLAP = 'appointment_services_no_resource_overlap';
const NO_ONE = '00000000-0000-0000-0000-000000000000';

/** A line ready to be written. */
interface PlannedLine {
  id?: string;
  serviceId: string;
  employeeId: string;
  resourceId: string | null;
  start: Date;
  end: Date;
  price: Prisma.Decimal;
}

/** Statuses an appointment can be checked out from (Phase 3). */
const CHECKOUT_STATUSES: readonly AppointmentStatus[] = ['CHECKED_IN', 'IN_SERVICE', 'COMPLETED'];

const STATUS_LABEL: Record<AppointmentStatus, string> = {
  BOOKED: 'booked',
  CONFIRMED: 'confirmed',
  CHECKED_IN: 'checked-in',
  IN_SERVICE: 'in-service',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  NO_SHOW: 'no-show',
};

/**
 * Appointments (BR-O4): booking one or more services with one or more staff,
 * walk-ins, editing, drag-to-reschedule, the status flow and its history.
 *
 * Overlaps are prevented by the database (exclusion constraints on employee
 * and resource time ranges), which holds under concurrent requests; this
 * service turns those violations into 409 SLOT_TAKEN / RESOURCE_TAKEN.
 * Opening hours, closures and rosters are checked here (422) and can be
 * overridden by the front desk with `allowOutsideAvailability`.
 *
 * Visibility: `appointments.view` sees every appointment at accessible
 * branches; `appointments.view-own` only those with a line the caller
 * performs (their linked employee profile).
 */
@Injectable()
export class AppointmentsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly outbox: OutboxService,
    private readonly branches: BranchesService,
    private readonly schedule: BranchScheduleService,
    private readonly customers: CustomersService,
    private readonly employees: EmployeesService,
    private readonly services: ServicesService,
    private readonly resources: ResourcesService,
    private readonly availability: AvailabilityService,
  ) {}

  onModuleInit(): void {
    this.customers.registerMergeParticipant('appointments', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) =>
        (
          await tx.appointment.updateMany({
            where: { tenantId, customerId: sourceId },
            data: { customerId: targetId },
          })
        ).count,
    });
    this.employees.registerRemovalGuard({
      assertCanRemove: async (tx, employeeId) => {
        const upcoming = await tx.appointmentLine.count({
          where: {
            tenantId: RequestContext.requireTenantId(),
            employeeId,
            blocksTime: true,
            endsAt: { gt: new Date() },
          },
        });
        if (upcoming) {
          throw businessRule(
            'HAS_UPCOMING_APPOINTMENTS',
            'Move or cancel this person’s upcoming appointments first',
          );
        }
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  list(query: ListAppointmentsQuery): Promise<PaginatedResult<AppointmentResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const timeZone = RequestContext.requireTenantRegion().timezone;
      const where: Prisma.AppointmentWhereInput = {
        AND: [
          await this.visibility(tx),
          {
            ...(query.branchId ? { branchId: query.branchId } : {}),
            ...(query.customerId ? { customerId: query.customerId } : {}),
            ...(query.employeeId ? { lines: { some: { employeeId: query.employeeId } } } : {}),
            ...(query.status?.length ? { status: { in: query.status } } : {}),
            ...(query.from || query.to
              ? {
                  startsAt: {
                    ...(query.from ? { gte: zonedTimeToUtc(query.from, 0, timeZone) } : {}),
                    ...(query.to ? { lt: zonedTimeToUtc(addDays(query.to, 1), 0, timeZone) } : {}),
                  },
                }
              : {}),
          },
        ],
      };
      const rows = await tx.appointment.findMany({
        where,
        include: APPOINTMENT_INCLUDE,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.appointment.count({ where });
      return PaginatedResult.of(rows.map(toAppointmentDto), total, query);
    });
  }

  /** Everything one calendar screen needs for a branch and a date range, in one request. */
  calendar(query: CalendarQuery): Promise<CalendarResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, query.branchId);
      const timeZone = branch.effectiveTimezone;
      const ownOnly = !RequestContext.hasPermission('appointments.view');
      const me = ownOnly
        ? await this.employees.findByUser(tx, RequestContext.requirePrincipal().userId)
        : null;

      const staff = await this.employees.staffSchedule(tx, {
        branchId: branch.id,
        timeZone,
        fromDate: query.from,
        toDate: query.to,
        bookableOnly: true,
        ...(ownOnly ? { employeeIds: me ? [me.id] : [] } : {}),
      });
      const opening = await this.schedule.openingTimes(tx, branch.id, query.from, query.to);
      const range = {
        start: localDayInterval(query.from, timeZone).start,
        end: localDayInterval(query.to, timeZone).end,
      };
      const rows = await tx.appointment.findMany({
        where: {
          AND: [
            await this.visibility(tx),
            { branchId: branch.id, startsAt: { lt: range.end }, endsAt: { gt: range.start } },
          ],
        },
        include: APPOINTMENT_INCLUDE,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      });

      const employees = staff.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        branchId: s.branchId,
        working: s.days.flatMap((d) => d.working).map(toRange),
      }));
      // People booked here who are not rostered here (moved, or booked
      // outside their roster) still need a column for their appointments.
      for (const row of rows) {
        for (const line of row.lines) {
          if (employees.some((e) => e.id === line.employeeId)) continue;
          if (ownOnly && line.employeeId !== me?.id) continue;
          employees.push({
            id: line.employeeId,
            fullName: line.employee.fullName,
            branchId: branch.id,
            working: [],
          });
        }
      }
      return {
        branchId: branch.id,
        timezone: timeZone,
        from: query.from,
        to: query.to,
        businessHours: opening.hours,
        closures: [...opening.closedDates].sort(),
        employees,
        appointments: rows.map(toAppointmentDto),
      };
    });
  }

  get(id: string): Promise<AppointmentResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toAppointmentDto(await this.find(tx, id)));
  }

  history(id: string): Promise<StatusChangeResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const appointment = await this.find(tx, id);
      const rows = await tx.appointmentStatusHistory.findMany({
        where: { tenantId: appointment.tenantId, appointmentId: id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map((r) => ({
        id: r.id,
        fromStatus: r.fromStatus,
        toStatus: r.toStatus,
        reason: r.reason,
        changedBy: { userId: r.changedById, name: r.changedByName },
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  /** Visit counts for a client's profile, across the branches the caller can access. */
  visitStats(customerId: string): Promise<VisitStatsResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const customer = await this.customers.find(tx, customerId);
      const allowed = RequestContext.branchFilter();
      const base: Prisma.AppointmentWhereInput = {
        tenantId: customer.tenantId,
        customerId,
        ...(allowed ? { branchId: { in: [...allowed] } } : {}),
      };
      const count = (status: AppointmentStatus) =>
        tx.appointment.count({ where: { ...base, status } });
      const visits = await count('COMPLETED');
      const noShows = await count('NO_SHOW');
      const cancellations = await count('CANCELLED');
      const last = await tx.appointment.findFirst({
        where: { ...base, status: 'COMPLETED' },
        orderBy: { startsAt: 'desc' },
        select: { startsAt: true },
      });
      const next = await tx.appointment.findFirst({
        where: { ...base, status: { in: ['BOOKED', 'CONFIRMED'] }, startsAt: { gte: new Date() } },
        orderBy: { startsAt: 'asc' },
        select: { startsAt: true },
      });
      return {
        visits,
        noShows,
        cancellations,
        lastVisitAt: last?.startsAt.toISOString() ?? null,
        nextAppointmentAt: next?.startsAt.toISOString() ?? null,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Booking and changes
  // ---------------------------------------------------------------------------

  async create(dto: CreateAppointmentDto): Promise<AppointmentResponseDto> {
    RequestContext.requirePrincipal();
    const result = await this.prisma.withCurrentTenant((tx) => this.book(tx, dto));
    result.emit();
    return toAppointmentDto(result.row);
  }

  /**
   * Books inside the caller's transaction (the front desk through `create`;
   * online booking and the waitlist with their own records in the same
   * transaction). Call `emit` once it commits. With `publish: false` the
   * `appointment.booked` event is not written yet (an online booking awaiting
   * its deposit is not confirmed to the client); `publishBooked` writes it later.
   */
  async book(
    tx: Tx,
    dto: CreateAppointmentDto,
    options: { publish?: boolean } = {},
  ): Promise<{ row: AppointmentRow; emit: () => void }> {
    const tenantId = RequestContext.requireTenantId();
    const branch = await this.branches.requireAccessible(tx, dto.branchId);
    RequestContext.assertBranchAccess(branch.id);
    if (branch.status !== 'ACTIVE') {
      throw businessRule('BRANCH_INACTIVE', 'This branch is closed for bookings');
    }
    const who = await this.resolveCustomer(tx, dto.customerId ?? null, dto.guestName ?? null);
    const lines = await this.planLines(tx, branch, dto.items, dto.allowOutsideAvailability);
    const source = dto.source ?? 'FRONT_DESK';
    const walkIn = source === 'WALK_IN';
    const status: AppointmentStatus = walkIn ? 'CHECKED_IN' : 'BOOKED';

    const appointment = await tx.appointment.create({
      data: {
        tenantId,
        branchId: branch.id,
        ...who,
        source,
        status,
        checkedInAt: walkIn ? new Date() : null,
        ...bounds(lines),
        notes: dto.notes ?? null,
        createdById: RequestContext.actor().userId,
      },
    });
    await this.insertLines(tx, appointment.id, lines);
    await this.recordStatus(
      tx,
      appointment.id,
      null,
      status,
      walkIn ? 'Walk-in' : source === 'ONLINE' ? 'Booked online' : null,
    );
    await this.audit.record(tx, {
      action: 'appointment.booked',
      entityType: 'appointment',
      entityId: appointment.id,
      after: {
        branchId: branch.id,
        customerId: who.customerId,
        status,
        source,
        lines: lines.map(lineSnapshot),
      },
      metadata: dto.allowOutsideAvailability ? { allowOutsideAvailability: true } : null,
    });
    const booked = await this.find(tx, appointment.id);
    if (options.publish !== false) await this.publish(tx, APPOINTMENT_EVENTS.booked, booked);
    return { row: booked, emit: () => this.emit(APPOINTMENT_EVENTS.booked, booked) };
  }

  /**
   * Writes the `appointment.booked` event of a booking made with
   * `publish: false`, once it is confirmed (an online deposit was paid), so
   * the confirmation goes out then. Nothing if it no longer stands.
   */
  async publishBooked(tx: Tx, tenantId: string, appointmentId: string): Promise<void> {
    const row = await tx.appointment.findFirst({
      where: { tenantId, id: appointmentId },
      include: APPOINTMENT_INCLUDE,
    });
    if (!row || !['BOOKED', 'CONFIRMED'].includes(row.status)) return;
    await this.publish(tx, APPOINTMENT_EVENTS.booked, row);
  }

  async update(id: string, dto: UpdateAppointmentDto): Promise<AppointmentResponseDto> {
    let linesChanged = false;
    const result = await this.prisma.withCurrentTenant(async (tx) => {
      const current = await this.lock(tx, id, dto.expectedUpdatedAt);
      const data: Prisma.AppointmentUncheckedUpdateInput = {};
      if (dto.notes !== undefined) data.notes = dto.notes;
      if (dto.customerId !== undefined || dto.guestName !== undefined) {
        Object.assign(
          data,
          await this.resolveCustomer(
            tx,
            dto.customerId !== undefined ? dto.customerId : current.customerId,
            dto.guestName !== undefined ? dto.guestName : current.guestName,
          ),
        );
      }
      if (dto.items) {
        this.assertEditable(current);
        const branch = await this.branches.requireAccessible(tx, current.branchId);
        const lines = await this.planLines(
          tx,
          branch,
          dto.items,
          dto.allowOutsideAvailability,
          current.id,
        );
        await tx.appointmentLine.deleteMany({
          where: { tenantId: current.tenantId, appointmentId: id },
        });
        await this.insertLines(tx, id, lines);
        Object.assign(data, bounds(lines));
        linesChanged = true;
      }
      // Always touch the row: updatedAt is the concurrency token.
      await tx.appointment.update({ where: { id }, data: { ...data, updatedAt: new Date() } });
      const after = await this.find(tx, id);
      await this.audit.record(tx, {
        action: 'appointment.updated',
        entityType: 'appointment',
        entityId: id,
        before: {
          customerId: current.customerId,
          guestName: current.guestName,
          notes: current.notes,
          ...(linesChanged ? { lines: current.lines.map(rowLineSnapshot) } : {}),
        },
        after: {
          customerId: after.customerId,
          guestName: after.guestName,
          notes: after.notes,
          ...(linesChanged ? { lines: after.lines.map(rowLineSnapshot) } : {}),
        },
      });
      if (linesChanged && after.startsAt.getTime() !== current.startsAt.getTime()) {
        await this.publish(tx, APPOINTMENT_EVENTS.rescheduled, after);
      }
      return after;
    });
    if (linesChanged) this.emit(APPOINTMENT_EVENTS.rescheduled, result);
    return toAppointmentDto(result);
  }

  /**
   * Moves the whole appointment so it starts at `startsAt` (every line keeps
   * its offset), optionally giving one line to another person. Line ids are
   * kept, so the calendar can animate the move.
   */
  async reschedule(id: string, dto: RescheduleAppointmentDto): Promise<AppointmentResponseDto> {
    if (Boolean(dto.lineId) !== Boolean(dto.employeeId)) {
      throw businessRule('LINE_AND_EMPLOYEE', 'Give both lineId and employeeId to reassign a line');
    }
    const result = await this.prisma.withCurrentTenant(async (tx) => {
      const current = await this.lock(tx, id, dto.expectedUpdatedAt);
      this.assertEditable(current);
      const branch = await this.branches.requireAccessible(tx, current.branchId);
      const delta = new Date(dto.startsAt).getTime() - current.startsAt.getTime();

      if (dto.lineId && !current.lines.some((l) => l.id === dto.lineId)) {
        throw new NotFoundException('Line not found in this appointment');
      }
      if (dto.employeeId) {
        const line = current.lines.find((l) => l.id === dto.lineId)!;
        const staff = await this.employees.forBooking(tx, [dto.employeeId]);
        assertQualified(staff.get(dto.employeeId)!, line.serviceId, line.service.name);
      }
      const planned: PlannedLine[] = current.lines.map((line) => ({
        id: line.id,
        serviceId: line.serviceId,
        employeeId: line.id === dto.lineId ? dto.employeeId! : line.employeeId,
        resourceId: line.resourceId,
        start: new Date(line.startsAt.getTime() + delta),
        end: new Date(line.endsAt.getTime() + delta),
        price: line.price,
      }));
      if (!dto.allowOutsideAvailability) await this.assertAvailable(tx, branch, planned);

      // Free the old times first, then take the new ones line by line, so a
      // line may move into time the same appointment held before.
      await tx.appointmentLine.updateMany({
        where: { tenantId: current.tenantId, appointmentId: id },
        data: { blocksTime: false },
      });
      await this.guardOverlaps(async () => {
        for (const line of planned) {
          await tx.appointmentLine.update({
            where: { id: line.id },
            data: {
              startsAt: line.start,
              endsAt: line.end,
              employeeId: line.employeeId,
              blocksTime: true,
            },
          });
        }
      });
      await tx.appointment.update({
        where: { id },
        data: { ...bounds(planned), updatedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: 'appointment.rescheduled',
        entityType: 'appointment',
        entityId: id,
        before: { lines: current.lines.map(rowLineSnapshot) },
        after: { lines: planned.map(lineSnapshot) },
        metadata: dto.allowOutsideAvailability ? { allowOutsideAvailability: true } : null,
      });
      const moved = await this.find(tx, id);
      if (moved.startsAt.getTime() !== current.startsAt.getTime()) {
        await this.publish(tx, APPOINTMENT_EVENTS.rescheduled, moved);
      }
      return moved;
    });
    this.emit(APPOINTMENT_EVENTS.rescheduled, result);
    return toAppointmentDto(result);
  }

  /** Moves an appointment along its status flow (BR-O4). */
  async transition(
    id: string,
    to: AppointmentStatus,
    reason?: string | null,
  ): Promise<AppointmentResponseDto> {
    const result = await this.prisma.withCurrentTenant((tx) =>
      this.transitionIn(tx, id, to, reason),
    );
    result.emit();
    return toAppointmentDto(result.row);
  }

  /**
   * Moves an appointment along its status flow inside the caller's
   * transaction; call `emit` once it commits. With `publish: false` a
   * cancellation writes no `appointment.cancelled` event: an online booking
   * whose deposit never came was not confirmed, so the client is not told it
   * was cancelled.
   */
  async transitionIn(
    tx: Tx,
    id: string,
    to: AppointmentStatus,
    reason?: string | null,
    options: { publish?: boolean } = {},
  ): Promise<{ row: AppointmentRow; emit: () => void }> {
    let from: AppointmentStatus | null = null;
    const result = await (async () => {
      const current = await this.lock(tx, id);
      if (current.status === to) return current; // repeated click: nothing to do
      if (!canTransition(current.status, to)) {
        throw conflict(
          'INVALID_TRANSITION',
          `A ${STATUS_LABEL[current.status]} appointment can't be marked ${STATUS_LABEL[to]}`,
        );
      }
      if (to === 'NO_SHOW' && current.startsAt > new Date()) {
        throw businessRule(
          'NOT_STARTED_YET',
          'An appointment can be a no-show only once it has started',
        );
      }
      from = current.status;
      const now = new Date();
      const data: Prisma.AppointmentUncheckedUpdateInput = { status: to };
      if (to === 'CHECKED_IN') data.checkedInAt = now;
      if (to === 'IN_SERVICE') {
        data.startedAt = now;
        data.checkedInAt = current.checkedInAt ?? now;
      }
      if (to === 'COMPLETED') {
        data.completedAt = now;
        data.checkedInAt = current.checkedInAt ?? now;
      }
      if (to === 'CANCELLED') {
        data.cancelledAt = now;
        data.cancellationReason = reason ?? null;
      }
      if (!BLOCKING_STATUSES.includes(to)) {
        await tx.appointmentLine.updateMany({
          where: { tenantId: current.tenantId, appointmentId: id },
          data: { blocksTime: false },
        });
      }
      await tx.appointment.update({ where: { id }, data });
      await this.recordStatus(tx, id, current.status, to, reason ?? null);
      await this.audit.record(tx, {
        action: to === 'CANCELLED' ? 'appointment.cancelled' : 'appointment.status-changed',
        entityType: 'appointment',
        entityId: id,
        before: { status: current.status },
        after: { status: to },
        metadata: reason ? { reason } : null,
      });
      const after = await this.find(tx, id);
      if (to === 'CANCELLED' && options.publish !== false) {
        await this.publish(tx, APPOINTMENT_EVENTS.cancelled, after);
      }
      return after;
    })();
    return {
      row: result,
      emit: () => {
        if (!from) return;
        this.emit(APPOINTMENT_EVENTS.statusChanged, result, from);
        if (to === 'CANCELLED') this.emit(APPOINTMENT_EVENTS.cancelled, result, from);
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Checkout (Phase 3): called by the sales module inside its transaction
  // ---------------------------------------------------------------------------

  /**
   * Locks an appointment for checkout: visible to the caller, at a branch they
   * can act in, and checked in, in service or completed. 404 / 409.
   */
  async lockForCheckout(tx: Tx, id: string): Promise<AppointmentRow> {
    const row = await this.lock(tx, id);
    if (!CHECKOUT_STATUSES.includes(row.status)) {
      throw conflict(
        'NOT_READY_FOR_CHECKOUT',
        `A ${STATUS_LABEL[row.status]} appointment can't be checked out. Check the client in first.`,
      );
    }
    return row;
  }

  /**
   * Marks a checked-out appointment completed (if it isn't yet) with its
   * history and audit entry. Returns the event to emit once the caller's
   * transaction has committed.
   */
  async completeForCheckout(tx: Tx, row: AppointmentRow): Promise<() => void> {
    if (row.status === 'COMPLETED') return () => undefined;
    const now = new Date();
    await tx.appointment.update({
      where: { id: row.id },
      data: { status: 'COMPLETED', completedAt: now, checkedInAt: row.checkedInAt ?? now },
    });
    await this.recordStatus(tx, row.id, row.status, 'COMPLETED', 'Checked out');
    await this.audit.record(tx, {
      action: 'appointment.status-changed',
      entityType: 'appointment',
      entityId: row.id,
      before: { status: row.status },
      after: { status: 'COMPLETED' },
      metadata: { reason: 'Checked out' },
    });
    const after = await this.find(tx, row.id);
    return () => this.emit(APPOINTMENT_EVENTS.statusChanged, after, row.status);
  }

  /**
   * Appointments at a branch on a local date that are waiting at the till:
   * checked in, in service or completed. The caller drops those already billed.
   */
  async checkoutCandidates(
    tx: Tx,
    branchId: string,
    date: string,
    timeZone: string,
  ): Promise<AppointmentRow[]> {
    const day = localDayInterval(date, timeZone);
    return tx.appointment.findMany({
      where: {
        AND: [
          await this.visibility(tx),
          {
            branchId,
            status: { in: [...CHECKOUT_STATUSES] },
            startsAt: { gte: day.start, lt: day.end },
          },
        ],
      },
      include: APPOINTMENT_INCLUDE,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  /**
   * Turns requested items into lines: catalogue duration and branch price,
   * skills, resources (picking a free one when not given), and unless the
   * front desk overrides it, opening hours and rosters.
   */
  private async planLines(
    tx: Tx,
    branch: BookingBranch,
    items: readonly AppointmentItemDto[],
    allowOutsideAvailability = false,
    excludeAppointmentId?: string,
  ): Promise<PlannedLine[]> {
    const catalogue = await this.services.forBooking(
      tx,
      branch.id,
      items.map((i) => i.serviceId),
    );
    const staff = await this.employees.forBooking(
      tx,
      items.map((i) => i.employeeId),
    );
    await this.resources.requireAtBranch(
      tx,
      branch.id,
      items.flatMap((i) => (i.resourceId ? [i.resourceId] : [])),
    );

    const planned = items
      .map((item) => {
        const service = catalogue.get(item.serviceId)!;
        assertQualified(staff.get(item.employeeId)!, service.id, service.name);
        if (
          item.resourceId &&
          service.resourceIds.length &&
          !service.resourceIds.includes(item.resourceId)
        ) {
          throw businessRule('RESOURCE_NOT_SUITABLE', `${service.name} can't use this resource`);
        }
        const start = new Date(item.startsAt);
        return {
          serviceId: service.id,
          employeeId: item.employeeId,
          resourceId: item.resourceId ?? null,
          start,
          end: new Date(start.getTime() + service.durationMinutes * 60_000),
          price: service.price,
          candidates: item.resourceId ? [] : service.resourceIds,
        };
      })
      .sort((a, b) => a.start.getTime() - b.start.getTime());

    // Pick a free resource for services that need one and didn't name it.
    for (const line of planned) {
      if (!line.candidates.length) continue;
      const busy = await this.availability.busyLines(
        tx,
        line,
        [],
        line.candidates,
        excludeAppointmentId,
      );
      const free = line.candidates.find(
        (id) =>
          !busy.some((b) => b.resourceId === id) &&
          !planned.some(
            (other) => other !== line && other.resourceId === id && overlaps(other, line),
          ),
      );
      if (!free) {
        throw conflict('RESOURCE_TAKEN', 'No suitable room or resource is free at this time');
      }
      line.resourceId = free;
    }

    const lines = planned.map(({ candidates: _candidates, ...line }) => line);
    if (!allowOutsideAvailability) await this.assertAvailable(tx, branch, lines);
    return lines;
  }

  /** 422 when a line falls outside opening hours, on a closure, or outside the person's roster. */
  private async assertAvailable(
    tx: Tx,
    branch: BookingBranch,
    lines: readonly PlannedLine[],
  ): Promise<void> {
    const timeZone = branch.effectiveTimezone;
    const dates = [...new Set(lines.map((l) => localDate(l.start, timeZone)))].sort();
    for (const date of dates) {
      const { open, closed } = await this.availability.openOn(tx, branch.id, date);
      for (const line of lines.filter((l) => localDate(l.start, timeZone) === date)) {
        if (closed) throw businessRule('BRANCH_CLOSED', 'The branch is closed on this date');
        if (!open.some((window) => contains(window, line))) {
          throw businessRule('OUTSIDE_BUSINESS_HOURS', 'This time is outside opening hours');
        }
      }
    }
    const rosters = await this.employees.staffSchedule(tx, {
      branchId: branch.id,
      timeZone,
      fromDate: dates[0]!,
      toDate: dates.at(-1)!,
      employeeIds: [...new Set(lines.map((l) => l.employeeId))],
    });
    for (const line of lines) {
      const person = rosters.find((r) => r.id === line.employeeId);
      const day = person?.days.find((d) => d.date === localDate(line.start, timeZone));
      if (!day?.working.some((w) => contains(w, line))) {
        throw businessRule(
          'EMPLOYEE_NOT_WORKING',
          'This staff member is not rostered here at this time (or is on leave)',
        );
      }
    }
  }

  private async insertLines(tx: Tx, appointmentId: string, lines: readonly PlannedLine[]) {
    const tenantId = RequestContext.requireTenantId();
    await this.guardOverlaps(() =>
      tx.appointmentLine.createMany({
        data: lines.map((line, index) => ({
          tenantId,
          appointmentId,
          serviceId: line.serviceId,
          employeeId: line.employeeId,
          resourceId: line.resourceId,
          startsAt: line.start,
          endsAt: line.end,
          price: line.price,
          sortOrder: index,
        })),
      }),
    );
  }

  /** Database overlap violations → 409 with a reason the calendar can show. */
  private async guardOverlaps<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isExclusionViolation(error, EMPLOYEE_OVERLAP)) {
        throw conflict('SLOT_TAKEN', 'This staff member already has a booking at this time');
      }
      if (isExclusionViolation(error, RESOURCE_OVERLAP)) {
        throw conflict('RESOURCE_TAKEN', 'This room or resource is already booked at this time');
      }
      throw error;
    }
  }

  private async resolveCustomer(
    tx: Tx,
    customerId: string | null,
    guestName: string | null,
  ): Promise<{ customerId: string | null; guestName: string | null }> {
    if (customerId) {
      await this.customers.requireActive(tx, customerId);
      return { customerId, guestName: null };
    }
    if (!guestName) {
      throw businessRule('CUSTOMER_REQUIRED', 'Choose a client or enter a name for the walk-in');
    }
    return { customerId: null, guestName };
  }

  private assertEditable(appointment: AppointmentRow): void {
    if (!EDITABLE_STATUSES.includes(appointment.status)) {
      throw conflict(
        'APPOINTMENT_LOCKED',
        `A ${STATUS_LABEL[appointment.status]} appointment can't be changed`,
      );
    }
  }

  /** Visible appointments for the caller (see class comment). */
  private async visibility(tx: Tx): Promise<Prisma.AppointmentWhereInput> {
    const allowed = RequestContext.branchFilter();
    const base: Prisma.AppointmentWhereInput = {
      tenantId: RequestContext.requireTenantId(),
      ...(allowed ? { branchId: { in: [...allowed] } } : {}),
    };
    // A service principal (the public booking page) acts on the business's own bookings.
    if (RequestContext.hasPermission('appointments.view') || RequestContext.principal()?.service) {
      return base;
    }
    const me = await this.employees.findByUser(tx, RequestContext.requirePrincipal().userId);
    return { ...base, lines: { some: { employeeId: me?.id ?? NO_ONE } } };
  }

  /** 404 for unknown, other-tenant, inaccessible and invisible appointments alike. */
  private async find(tx: Tx, id: string): Promise<AppointmentRow> {
    const row = await tx.appointment.findFirst({
      where: { AND: [await this.visibility(tx), { id }] },
      include: APPOINTMENT_INCLUDE,
    });
    if (!row) throw new NotFoundException('Appointment not found');
    return row;
  }

  /**
   * Locks the appointment row for the rest of the transaction (concurrent
   * changes queue up) and, when given, checks the caller saw the latest version.
   */
  private async lock(tx: Tx, id: string, expectedUpdatedAt?: string): Promise<AppointmentRow> {
    await tx.$queryRaw`SELECT id FROM appointments
      WHERE id = ${id}::uuid AND tenant_id = ${RequestContext.requireTenantId()}::uuid FOR UPDATE`;
    const row = await this.find(tx, id);
    RequestContext.assertBranchAccess(row.branchId);
    if (expectedUpdatedAt && new Date(expectedUpdatedAt).getTime() !== row.updatedAt.getTime()) {
      throw conflict(
        'STALE_APPOINTMENT',
        'Someone else changed this appointment. Reload it and try again.',
      );
    }
    return row;
  }

  private async recordStatus(
    tx: Tx,
    appointmentId: string,
    fromStatus: AppointmentStatus | null,
    toStatus: AppointmentStatus,
    reason: string | null,
  ): Promise<void> {
    const actor = RequestContext.actor();
    await tx.appointmentStatusHistory.create({
      data: {
        tenantId: RequestContext.requireTenantId(),
        appointmentId,
        fromStatus,
        toStatus,
        reason,
        changedById: actor.userId,
        changedByName: actor.name,
      },
    });
  }

  /**
   * Writes the event to the transactional outbox in the caller's transaction
   * (ADR-022), so it is relayed if and only if the change commits. Client
   * messages (confirmations, reminders) react to these, out of the request:
   * a message provider that is down never fails or slows a booking.
   */
  private async publish(tx: Tx, type: string, row: AppointmentRow): Promise<void> {
    await this.outbox.publish(tx, {
      type,
      tenantId: row.tenantId,
      aggregateId: row.id,
      payload: {
        appointmentId: row.id,
        branchId: row.branchId,
        customerId: row.customerId,
        startsAt: row.startsAt.toISOString(),
        status: row.status,
        source: row.source,
      },
    });
  }

  private emit(event: string, row: AppointmentRow, fromStatus?: AppointmentStatus): void {
    const payload: AppointmentEvent = {
      tenantId: row.tenantId,
      appointmentId: row.id,
      branchId: row.branchId,
      customerId: row.customerId,
      startsAt: row.startsAt.toISOString(),
      status: row.status,
      ...(fromStatus ? { fromStatus } : {}),
      actorUserId: RequestContext.actor().userId,
    };
    this.events.emit(event, payload);
  }
}

function assertQualified(
  employee: { fullName: string; serviceIds: ReadonlySet<string> },
  serviceId: string,
  serviceName: string,
): void {
  if (employee.serviceIds.size && !employee.serviceIds.has(serviceId)) {
    throw businessRule(
      'EMPLOYEE_NOT_QUALIFIED',
      `${employee.fullName} doesn't perform ${serviceName}`,
    );
  }
}

function bounds(lines: readonly Interval[]): { startsAt: Date; endsAt: Date } {
  return {
    startsAt: new Date(Math.min(...lines.map((l) => l.start.getTime()))),
    endsAt: new Date(Math.max(...lines.map((l) => l.end.getTime()))),
  };
}

const toRange = (i: Interval) => ({ startsAt: i.start.toISOString(), endsAt: i.end.toISOString() });

function lineSnapshot(line: PlannedLine) {
  return {
    serviceId: line.serviceId,
    employeeId: line.employeeId,
    resourceId: line.resourceId,
    startsAt: line.start.toISOString(),
    endsAt: line.end.toISOString(),
  };
}

function rowLineSnapshot(line: AppointmentRow['lines'][number]) {
  return {
    serviceId: line.serviceId,
    employeeId: line.employeeId,
    resourceId: line.resourceId,
    startsAt: line.startsAt.toISOString(),
    endsAt: line.endsAt.toISOString(),
  };
}
