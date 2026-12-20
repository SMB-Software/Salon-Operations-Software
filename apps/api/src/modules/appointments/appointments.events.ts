import type { AppointmentStatus } from '@salon/shared';

/**
 * Domain events of the appointments module, emitted in-process after the
 * transaction commits (docs/10 boundary rule 4). Notifications (Phase 8)
 * subscribe to them; a transactional outbox replaces this when delivery must
 * survive a crash.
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
