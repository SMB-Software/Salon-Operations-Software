import type { AppointmentStatus } from '@salon/shared';

/**
 * Domain events of the appointments module. Emitted in-process after the
 * transaction commits (docs/10 boundary rule 4), and since Phase 8 booked,
 * rescheduled and cancelled are also written to the transactional outbox in
 * the same transaction (ADR-022): client messages subscribe there, so they
 * survive a crash between the commit and the listener.
 */
export const APPOINTMENT_EVENTS = {
  booked: 'appointment.booked',
  rescheduled: 'appointment.rescheduled',
  statusChanged: 'appointment.status-changed',
  cancelled: 'appointment.cancelled',
} as const;

export interface AppointmentEvent {
  tenantId: string;
  appointmentId: string;
  branchId: string;
  customerId: string | null;
  startsAt: string;
  status: AppointmentStatus;
  /** For status changes. */
  fromStatus?: AppointmentStatus;
  actorUserId: string | null;
}
