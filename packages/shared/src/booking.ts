/**
 * Phase 9 — online booking, deposits and the waitlist. Shared by the API
 * (authoritative) and the web app: the public booking page and the staff
 * screens show the same rules the API enforces (the booking window, the
 * deposit for a basket, whether a client may still cancel online).
 */
import { compareMoney, divRound, fromCents, subtractMoney, toCents } from './pricing.js';
import { addDays, localDate } from './time.js';

// -----------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------

/** NONE: no deposit. FIXED: an amount per booking. PERCENT: a share of the booking's price. */
export const DEPOSIT_MODES = ['NONE', 'FIXED', 'PERCENT'] as const;
export type DepositMode = (typeof DEPOSIT_MODES)[number];

export const DEPOSIT_MODE_LABELS: Record<DepositMode, string> = {
  NONE: 'No deposit',
  FIXED: 'A fixed amount',
  PERCENT: 'A share of the price',
};

/** Bounds of the settings (the API validates them; the form shows them). */
export const ONLINE_BOOKING_LIMITS = {
  /** How soon a client may book, in minutes from now: up to a week. */
  leadTimeMinutes: { min: 0, max: 10_080 },
  /** How far ahead, in days. */
  horizonDays: { min: 1, max: 365 },
  /** Until how many hours before the start a client may cancel online (0: until it starts). */
  cancellationHours: { min: 0, max: 336 },
  /** How long a slot is held while the client pays the deposit. */
  depositHoldMinutes: { min: 10, max: 120 },
  /** Services in one online booking. */
  maxServices: 5,
  /** Upcoming online bookings one phone number may hold at a business (anti-abuse). */
  maxActivePerPhone: 3,
} as const;

/** Settings → Online booking (GET/PUT /online-booking/settings). */
export interface OnlineBookingSettings {
  enabled: boolean;
  leadTimeMinutes: number;
  horizonDays: number;
  cancellationHours: number;
  allowStaffChoice: boolean;
  depositMode: DepositMode;
  /** FIXED: an amount ("1000.00"); PERCENT: a rate ("25"). Null with NONE. */
  depositValue: string | null;
  depositHoldMinutes: number;
  welcomeMessage: string | null;
  /** Cancellation and deposit policy, shown before the client books. */
  policy: string | null;
  /** Services clients can book online. */
  serviceIds: string[];
  /** The public page of the business. */
  bookingUrl: string;
  /** Whether the platform can take card payments (deposits need it). */
  paymentsAvailable: boolean;
  updatedAt: string | null;
}

// -----------------------------------------------------------------------------
// Rules
// -----------------------------------------------------------------------------

/**
 * The deposit for a booking whose services cost `total`: nothing with NONE;
 * the fixed amount, but never more than the booking; or the percentage of
 * the total, rounded half-up to the cent. "0.00" means no deposit.
 */
export function depositAmount(mode: DepositMode, value: string | null, total: string): string {
  if (mode === 'NONE' || !value) return '0.00';
  const totalCents = toCents(total);
  if (totalCents <= 0n) return '0.00';
  let cents: bigint;
  if (mode === 'FIXED') {
    cents = toCents(value);
  } else {
    // A rate has up to 4 decimals: scale it to an integer of 1/10000 percent.
    const [whole = '0', fraction = ''] = value.split('.');
    const rate = BigInt(whole + fraction.padEnd(4, '0').slice(0, 4));
    cents = divRound(totalCents * rate, 1_000_000n);
  }
  return fromCents(cents > totalCents ? totalCents : cents < 0n ? 0n : cents);
}

export interface BookingWindowSettings {
  leadTimeMinutes: number;
  horizonDays: number;
}

/**
 * When a client may book from `now`: no earlier than the lead time, and no
 * later than the last local date of the horizon (today + horizonDays).
 */
export function bookingWindow(
  now: Date,
  settings: BookingWindowSettings,
  timeZone: string,
): { earliest: Date; firstDate: string; lastDate: string } {
  const earliest = new Date(now.getTime() + settings.leadTimeMinutes * 60_000);
  return {
    earliest,
    firstDate: localDate(earliest, timeZone),
    lastDate: addDays(localDate(now, timeZone), settings.horizonDays),
  };
}

/** Whether a start time lies inside the booking window. */
export function isWithinBookingWindow(
  start: Date,
  now: Date,
  settings: BookingWindowSettings,
  timeZone: string,
): boolean {
  const window = bookingWindow(now, settings, timeZone);
  return start >= window.earliest && localDate(start, timeZone) <= window.lastDate;
}

/** Whether a client may still cancel online: up to `cancellationHours` before the start. */
export function canCancelOnline(startsAt: Date, now: Date, cancellationHours: number): boolean {
  return now.getTime() <= startsAt.getTime() - cancellationHours * 3_600_000;
}

/** What is left of a deposit to use at the till: paid − applied − refunded. */
export function depositRemaining(deposit: {
  amount: string;
  applied: string;
  refunded: string;
}): string {
  const left = subtractMoney(subtractMoney(deposit.amount, deposit.applied), deposit.refunded);
  return compareMoney(left, '0') < 0 ? '0.00' : left;
}

/** Booking references: 8 characters without look-alikes (no 0/O, 1/I/L). */
export const BOOKING_REFERENCE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const BOOKING_REFERENCE_PATTERN = /^[A-HJKMNP-Z2-9]{8}$/;

/** "K7MQ2XPA" → "K7MQ-2XPA" for reading out on the phone. */
export const formatBookingReference = (reference: string): string =>
  reference.length === 8 ? `${reference.slice(0, 4)}-${reference.slice(4)}` : reference;

// -----------------------------------------------------------------------------
// Online bookings and deposits
// -----------------------------------------------------------------------------

/**
 * PENDING_PAYMENT: the slot is held while the client pays the deposit.
 * CONFIRMED: booked (paid, or no deposit needed). EXPIRED: the deposit was
 * not paid in time and the slot was released. CANCELLED: cancelled later.
 */
export const ONLINE_BOOKING_STATUSES = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'EXPIRED',
  'CANCELLED',
] as const;
export type OnlineBookingStatus = (typeof ONLINE_BOOKING_STATUSES)[number];

export const ONLINE_BOOKING_STATUS_LABELS: Record<OnlineBookingStatus, string> = {
  PENDING_PAYMENT: 'Waiting for the deposit',
  CONFIRMED: 'Confirmed',
  EXPIRED: 'Deposit not paid',
  CANCELLED: 'Cancelled',
};

/**
 * PENDING → PAID, FAILED or EXPIRED; FAILED → PAID or EXPIRED (another try);
 * EXPIRED → PAID (a payment that arrived after the hold); PAID → REFUNDED.
 * A paid deposit is the client's money until it is used at the till or paid back.
 */
export const BOOKING_DEPOSIT_STATUSES = [
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REFUNDED',
] as const;
export type BookingDepositStatus = (typeof BOOKING_DEPOSIT_STATUSES)[number];

export const BOOKING_DEPOSIT_STATUS_LABELS: Record<BookingDepositStatus, string> = {
  PENDING: 'Awaiting payment',
  PAID: 'Paid',
  FAILED: 'Payment failed',
  EXPIRED: 'Not paid in time',
  REFUNDED: 'Refunded',
};

/** A redirect to the payment provider's page (a form post or a link). */
export interface HostedCheckout {
  method: 'GET' | 'POST';
  url: string;
  fields: Record<string, string>;
}

export interface BookingDeposit {
  id: string;
  onlineBookingId: string;
  reference: string;
  appointmentId: string;
  appointmentStartsAt: string;
  branchId: string;
  customer: { id: string; fullName: string; phone: string | null };
  amount: string;
  /** Used at the till so far (payments less their reversals). */
  applied: string;
  refunded: string;
  remaining: string;
  currencyCode: string;
  status: BookingDepositStatus;
  provider: string;
  providerPaymentId: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  refundReference: string | null;
  createdAt: string;
}

/** What staff see of an appointment booked online. */
export interface AppointmentOnlineBooking {
  id: string;
  reference: string;
  status: OnlineBookingStatus;
  holdExpiresAt: string | null;
  deposit: BookingDeposit | null;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// The public booking page (no sign-in)
// -----------------------------------------------------------------------------

export interface PublicBranch {
  id: string;
  name: string;
  addressLine1: string | null;
  city: string | null;
  phone: string | null;
  timezone: string;
}

/** GET /public/booking/:slug — the business and its rules. */
export interface PublicBusiness {
  slug: string;
  name: string;
  brandColor: string | null;
  currencyCode: string;
  defaultLocale: string;
  welcomeMessage: string | null;
  policy: string | null;
  leadTimeMinutes: number;
  horizonDays: number;
  cancellationHours: number;
  allowStaffChoice: boolean;
  depositMode: DepositMode;
  depositValue: string | null;
  branches: PublicBranch[];
}

export interface PublicService {
  id: string;
  name: string;
  description: string | null;
  categoryName: string | null;
  durationMinutes: number;
  /** At this branch. */
  price: string;
  /** Who can do it here (empty when the business doesn't let clients choose). */
  staff: { id: string; name: string }[];
}

/** GET /public/booking/:slug/services?branchId= */
export interface PublicCatalogue {
  branchId: string;
  services: PublicService[];
}

/** GET /public/booking/:slug/availability */
export interface PublicSlot {
  startsAt: string;
  endsAt: string;
}

/** A booking as its client sees it (through their private link). */
export interface OnlineBookingView {
  reference: string;
  status: OnlineBookingStatus;
  businessName: string;
  /** The business's language, for dates and money on the page. */
  locale: string;
  branch: PublicBranch;
  customerName: string;
  startsAt: string;
  endsAt: string;
  services: { name: string; staff: string; startsAt: string; durationMinutes: number }[];
  total: string;
  currencyCode: string;
  deposit: { amount: string; status: BookingDepositStatus; paidAt: string | null } | null;
  /** While the deposit is awaited: when the held slot is released. */
  holdExpiresAt: string | null;
  /** While the deposit is awaited: where to pay. */
  payment: HostedCheckout | null;
  canCancel: boolean;
  cancellationHours: number;
  policy: string | null;
}

/** POST /public/booking/:slug/bookings — the view plus the client's private link. */
export interface OnlineBookingCreated extends OnlineBookingView {
  /** Opens and cancels the booking; shown once, in the confirmation. */
  manageToken: string;
}

// -----------------------------------------------------------------------------
// Waitlist (G-15)
// -----------------------------------------------------------------------------

/**
 * WAITING: wants a time on that date. OFFERED: told a time opened up.
 * BOOKED: has an appointment from it. EXPIRED: the date passed. CANCELLED.
 */
export const WAITLIST_STATUSES = ['WAITING', 'OFFERED', 'BOOKED', 'EXPIRED', 'CANCELLED'] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export const WAITLIST_STATUS_LABELS: Record<WaitlistStatus, string> = {
  WAITING: 'Waiting',
  OFFERED: 'Told a time opened',
  BOOKED: 'Booked',
  EXPIRED: 'Date passed',
  CANCELLED: 'Removed',
};

/** Entries still looking for a time. */
export const OPEN_WAITLIST_STATUSES: readonly WaitlistStatus[] = ['WAITING', 'OFFERED'];

export const WAITLIST_SOURCES = ['FRONT_DESK', 'ONLINE'] as const;
export type WaitlistSource = (typeof WAITLIST_SOURCES)[number];

export interface WaitlistEntry {
  id: string;
  branchId: string;
  customer: { id: string; fullName: string; phone: string | null };
  service: { id: string; name: string };
  employee: { id: string; fullName: string } | null;
  /** Local date wanted. */
  date: string;
  /** Minutes after local midnight; null = any time that day. */
  fromMinute: number | null;
  toMinute: number | null;
  notes: string | null;
  status: WaitlistStatus;
  source: WaitlistSource;
  offeredAt: string | null;
  appointmentId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Whether a slot starting at `minute` (local) suits an entry's time window. */
export function suitsWaitlistWindow(
  entry: { fromMinute: number | null; toMinute: number | null },
  minute: number,
): boolean {
  if (entry.fromMinute !== null && minute < entry.fromMinute) return false;
  if (entry.toMinute !== null && minute > entry.toMinute) return false;
  return true;
}
