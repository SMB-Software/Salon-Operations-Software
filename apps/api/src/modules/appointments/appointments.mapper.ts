import { Prisma } from '../../generated/prisma/client.js';
import type { AppointmentResponseDto } from './dto/appointment.dto.js';

export const APPOINTMENT_INCLUDE = {
  customer: { select: { id: true, fullName: true, phone: true, email: true, allergies: true } },
  lines: {
    include: {
      service: { select: { name: true } },
      employee: { select: { fullName: true, userId: true } },
      resource: { select: { name: true } },
    },
    orderBy: [{ startsAt: 'asc' }, { sortOrder: 'asc' }],
  },
} as const satisfies Prisma.AppointmentInclude;

export type AppointmentRow = Prisma.AppointmentGetPayload<{ include: typeof APPOINTMENT_INCLUDE }>;

export function toAppointmentDto(row: AppointmentRow): AppointmentResponseDto {
  const total = row.lines.reduce((sum, l) => sum.plus(l.price), new Prisma.Decimal(0));
  return {
    id: row.id,
    branchId: row.branchId,
    status: row.status,
    source: row.source,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    customer: row.customer,
    guestName: row.guestName,
    notes: row.notes,
    cancellationReason: row.cancellationReason,
    lines: row.lines.map((l) => ({
      id: l.id,
      serviceId: l.serviceId,
      serviceName: l.service.name,
      employeeId: l.employeeId,
      employeeName: l.employee.fullName,
      resourceId: l.resourceId,
      resourceName: l.resource?.name ?? null,
      startsAt: l.startsAt.toISOString(),
      endsAt: l.endsAt.toISOString(),
      price: l.price.toFixed(2),
    })),
    total: total.toFixed(2),
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
