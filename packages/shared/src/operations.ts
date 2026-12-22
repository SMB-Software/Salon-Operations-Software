/**
 * Response contracts of the Phase 2 API (core salon operations), shared with
 * the web app. Same rules as contracts.ts: timestamps are ISO 8601 UTC
 * strings, local dates are `YYYY-MM-DD`, times of day are minutes after
 * local midnight, money is a decimal string.
 */

import type { ChannelConsent } from './messaging.js';

// -----------------------------------------------------------------------------
// Customers
// -----------------------------------------------------------------------------

export const GENDERS = ['FEMALE', 'MALE', 'OTHER'] as const;
export type Gender = (typeof GENDERS)[number];

export interface MarketingConsent {
  sms: boolean;
  whatsapp: boolean;
  email: boolean;
  /** When any consent flag last changed (null: never recorded). */
  updatedAt: string | null;
}

export interface CustomerSummary {
  id: string;
  fullName: string;
  /** E.164. */
  phone: string | null;
  email: string | null;
}

export interface Customer extends CustomerSummary {
  gender: Gender | null;
  dateOfBirth: string | null;
  addressLine1: string | null;
  city: string | null;
  /** Allergies and sensitivities, shown as an alert on bookings. */
  allergies: string | null;
  preferredLocale: string | null;
  consent: MarketingConsent;
  /**
   * Consent to appointment messages (confirmations, reminders, expiry notices)
   * per channel, Phase 8 (BR-N1). Separate from marketing consent; shares its
   * `updatedAt`.
   */
  reminders: ChannelConsent;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerNote {
  id: string;
  body: string;
  pinned: boolean;
  author: { userId: string | null; name: string | null };
  createdAt: string;
  updatedAt: string;
}

export interface CustomerVisitStats {
  /** Completed appointments. */
  visits: number;
  noShows: number;
  cancellations: number;
  lastVisitAt: string | null;
  nextAppointmentAt: string | null;
}

// -----------------------------------------------------------------------------
// Service catalogue and resources
// -----------------------------------------------------------------------------

export const RESOURCE_TYPES = ['ROOM', 'CHAIR', 'BED', 'STATION', 'EQUIPMENT', 'OTHER'] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export interface Resource {
  id: string;
  branchId: string;
  name: string;
  type: ResourceType;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceCategory {
  id: string;
  name: string;
  sortOrder: number;
  serviceCount: number;
}

export interface ServiceBranchPrice {
  branchId: string;
  price: string;
  /** Null: the service's standard duration. */
  durationMinutes: number | null;
}

export interface Service {
  id: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  durationMinutes: number;
  /** Standard price; a branch price overrides it at that branch. */
  price: string;
  isActive: boolean;
  sortOrder: number;
  branchPrices: ServiceBranchPrice[];
  /** Services suggested as add-ons when this one is booked. */
  addonServiceIds: string[];
  /** When set, a booking needs one of these resources (e.g. a treatment room). */
  resourceIds: string[];
  createdAt: string;
  updatedAt: string;
}

// -----------------------------------------------------------------------------
// Staff
// -----------------------------------------------------------------------------

export type EmployeeStatus = 'ACTIVE' | 'INACTIVE';

export interface EmployeeSummary {
  id: string;
  fullName: string;
  branchId: string;
}

export interface Employee extends EmployeeSummary {
  jobTitle: string | null;
  phone: string | null;
  email: string | null;
  /** The linked login (a member of the business), if any. */
  userId: string | null;
  status: EmployeeStatus;
  /** Appears on the calendar and can take bookings. */
  bookable: boolean;
  hiredOn: string | null;
  sortOrder: number;
  /** Services this person performs. Empty = not restricted (any service). */
  serviceIds: string[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Working hours. A weekly rule (weekday set) repeats every week; a dated rule
 * (date set) replaces the weekly rules for that one date.
 */
export interface ShiftRule {
  id: string;
  branchId: string;
  weekday: number | null;
  date: string | null;
  startMinute: number;
  endMinute: number;
}

export const LEAVE_TYPES = ['ANNUAL', 'SICK', 'CASUAL', 'UNPAID', 'OTHER'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export interface Leave {
  id: string;
  employeeId: string;
  type: LeaveType;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  branchId: string;
  clockInAt: string;
  clockOutAt: string | null;
  note: string | null;
}

export interface TimeRange {
  startsAt: string;
  endsAt: string;
}

export interface RosterDay {
  date: string;
  /** Working time at the branch after leave is taken out. */
  working: TimeRange[];
  onLeave: boolean;
}

export interface RosterEntry {
  employee: EmployeeSummary;
  days: RosterDay[];
}

// -----------------------------------------------------------------------------
// Branch opening hours
// -----------------------------------------------------------------------------

export interface BusinessHours {
  weekday: number;
  openMinute: number;
  closeMinute: number;
}

export interface BranchClosure {
  id: string;
  date: string;
  reason: string | null;
}

export interface BranchSchedule {
  branchId: string;
  /** The branch timezone, or the business timezone when the branch has none. */
  timezone: string;
  /** Weekdays without an entry are closed. Empty: opening hours not set (no restriction). */
  hours: BusinessHours[];
  /** Upcoming closures (today onwards). */
  closures: BranchClosure[];
}

// -----------------------------------------------------------------------------
// Appointments
// -----------------------------------------------------------------------------

export const APPOINTMENT_STATUSES = [
  'BOOKED',
  'CONFIRMED',
  'CHECKED_IN',
  'IN_SERVICE',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_SOURCES = ['FRONT_DESK', 'PHONE', 'WALK_IN', 'ONLINE'] as const;
export type AppointmentSource = (typeof APPOINTMENT_SOURCES)[number];

/** Allowed status changes (BR-O4). The API enforces them; the UI shows matching actions. */
export const APPOINTMENT_TRANSITIONS: Readonly<
  Record<AppointmentStatus, readonly AppointmentStatus[]>
> = {
  BOOKED: ['CONFIRMED', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW'],
  CONFIRMED: ['CHECKED_IN', 'CANCELLED', 'NO_SHOW'],
  CHECKED_IN: ['IN_SERVICE', 'COMPLETED', 'CANCELLED'],
  IN_SERVICE: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

/** Statuses whose time slots are taken (cancelled and no-show free the time). */
export const BLOCKING_STATUSES: readonly AppointmentStatus[] = [
  'BOOKED',
  'CONFIRMED',
  'CHECKED_IN',
  'IN_SERVICE',
  'COMPLETED',
];

/** Statuses in which the services, times and staff can still be changed. */
export const EDITABLE_STATUSES: readonly AppointmentStatus[] = [
  'BOOKED',
  'CONFIRMED',
  'CHECKED_IN',
];

export const canTransition = (from: AppointmentStatus, to: AppointmentStatus): boolean =>
  APPOINTMENT_TRANSITIONS[from].includes(to);

export interface AppointmentLine {
  id: string;
  serviceId: string;
  serviceName: string;
  employeeId: string;
  employeeName: string;
  resourceId: string | null;
  resourceName: string | null;
  startsAt: string;
  endsAt: string;
  /** Catalogue price when booked (the branch price if set). */
  price: string;
}

export interface AppointmentCustomer extends CustomerSummary {
  allergies: string | null;
}

export interface Appointment {
  id: string;
  branchId: string;
  status: AppointmentStatus;
  source: AppointmentSource;
  startsAt: string;
  endsAt: string;
  customer: AppointmentCustomer | null;
  /** Name of a walk-in without a client profile. */
  guestName: string | null;
  notes: string | null;
  cancellationReason: string | null;
  lines: AppointmentLine[];
  /** Sum of line prices, as a decimal string. */
  total: string;
  checkedInAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  /** Send back as `expectedUpdatedAt` when changing the appointment. */
  updatedAt: string;
}

export interface AppointmentStatusChange {
  id: string;
  fromStatus: AppointmentStatus | null;
  toStatus: AppointmentStatus;
  reason: string | null;
  changedBy: { userId: string | null; name: string | null };
  createdAt: string;
}

export interface CalendarEmployee extends EmployeeSummary {
  /** Working time within the requested range (shifts minus leave). */
  working: TimeRange[];
}

/** GET /appointments/calendar: everything one calendar screen needs. */
export interface CalendarResponse {
  branchId: string;
  timezone: string;
  from: string;
  to: string;
  businessHours: BusinessHours[];
  /** Closed dates in the range. */
  closures: string[];
  employees: CalendarEmployee[];
  appointments: Appointment[];
}

export interface AvailabilitySlotItem {
  serviceId: string;
  employeeId: string;
  resourceId: string | null;
  startsAt: string;
  endsAt: string;
}

export interface AvailabilitySlot {
  startsAt: string;
  endsAt: string;
  items: AvailabilitySlotItem[];
}
