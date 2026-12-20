/**
 * Phase 5: packages, memberships and loyalty (BR-P1–P3).
 *
 * Contracts shared by the API and the web app, and the pure maths both use:
 * points earned on a sale, points taken back on a refund, points ↔ money,
 * and the dates a package or membership is valid. Same conventions as
 * sales.ts: money is a decimal string, local dates are `YYYY-MM-DD`, points
 * are whole numbers.
 */
import type { CustomerSummary } from './operations.js';
import { fromCents, toCents } from './pricing.js';
import { addDays, isLocalDate } from './time.js';

// =============================================================================
// Packages (BR-P1)
// =============================================================================

/** A service included in a package, with its number of sessions. */
export interface PackageServiceLine {
  serviceId: string;
  serviceName: string;
  quantity: number;
}

/** A package in the catalogue: sessions of one or more services for one price. */
export interface ServicePackage {
  id: string;
  name: string;
  description: string | null;
  price: string;
  /** Days it can be used from the day it is bought; null = no expiry. */
  validityDays: number | null;
  isActive: boolean;
  sortOrder: number;
  services: PackageServiceLine[];
  createdAt: string;
  updatedAt: string;
}

/**
 * PENDING: sold on an invoice not paid yet. ACTIVE: usable (until it
 * expires). CANCELLED: stopped by hand or refunded. VOID: its sale was voided.
 */
export const CUSTOMER_PACKAGE_STATUSES = ['PENDING', 'ACTIVE', 'CANCELLED', 'VOID'] as const;
export type CustomerPackageStatus = (typeof CUSTOMER_PACKAGE_STATUSES)[number];

export interface CustomerPackageItem {
  id: string;
  serviceId: string;
  serviceName: string;
  /** Sessions bought. */
  quantity: number;
  /** Sessions used (redemptions net of restores). */
  used: number;
  /** quantity − used. */
  remaining: number;
}

/** A package a client holds. */
export interface CustomerPackage {
  id: string;
  packageId: string;
  /** Frozen name and price at sale. */
  name: string;
  price: string;
  status: CustomerPackageStatus;
  customer: CustomerSummary;
  branchId: string;
  /** Local date of the sale. */
  purchasedOn: string;
  /** Last day it can be used; null = no expiry. */
  expiresOn: string | null;
  /** ACTIVE, not expired and with sessions left (at the business's today). */
  usable: boolean;
  expired: boolean;
  soldInvoice: { id: string; number: string };
  items: CustomerPackageItem[];
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export const PACKAGE_USAGE_TYPES = ['REDEEM', 'RESTORE'] as const;
export type PackageUsageType = (typeof PACKAGE_USAGE_TYPES)[number];

/** One session used (REDEEM), or given back when its invoice was voided (RESTORE). */
export interface PackageUsage {
  id: string;
  type: PackageUsageType;
  serviceName: string;
  /** Positive: sessions used; negative: sessions given back. */
  quantity: number;
  invoice: { id: string; number: string } | null;
  employeeName: string | null;
  businessDate: string;
  actorName: string | null;
  createdAt: string;
}

export interface CustomerPackageDetail extends CustomerPackage {
  usages: PackageUsage[];
}

// =============================================================================
// Memberships (BR-P2)
// =============================================================================

export interface MembershipPlan {
  id: string;
  name: string;
  description: string | null;
  price: string;
  /** How long one purchase lasts, in calendar months. */
  durationMonths: number;
  /** Discount on services while the membership is current, as a percentage. */
  discountRate: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Same lifecycle as packages: PENDING until paid, then ACTIVE (until it ends). */
export const CUSTOMER_MEMBERSHIP_STATUSES = ['PENDING', 'ACTIVE', 'CANCELLED', 'VOID'] as const;
export type CustomerMembershipStatus = (typeof CUSTOMER_MEMBERSHIP_STATUSES)[number];

export interface CustomerMembership {
  id: string;
  planId: string;
  /** Frozen at sale. */
  planName: string;
  price: string;
  discountRate: string;
  status: CustomerMembershipStatus;
  customer: CustomerSummary;
  branchId: string;
  startsOn: string;
  /** Last day of the membership. */
  endsOn: string;
  /** ACTIVE and today is within startsOn–endsOn: its discount applies. */
  current: boolean;
  soldInvoice: { id: string; number: string };
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
}

// =============================================================================
// Loyalty (BR-P3)
// =============================================================================

/** The business's points programme. */
export interface LoyaltyProgram {
  isEnabled: boolean;
  /** Shown to clients, e.g. "Glow Rewards". */
  name: string;
  /** Money spent (after discounts, before tax) for one point. */
  spendPerPoint: string;
  /** What one point is worth when paying with points. */
  pointValue: string;
  /** Fewest points a client must hold to pay with points. */
  minRedeemPoints: number;
  updatedAt: string | null;
}

/**
 * EARN: points for a paid sale. REDEEM: points spent as a payment.
 * REVERSAL: a void or refund taking earned points back, or giving spent
 * points back. ADJUST: by hand, with a reason. MERGE: moved between two
 * client profiles that were merged.
 */
export const LOYALTY_TRANSACTION_TYPES = ['EARN', 'REDEEM', 'REVERSAL', 'ADJUST', 'MERGE'] as const;
export type LoyaltyTransactionType = (typeof LOYALTY_TRANSACTION_TYPES)[number];

export interface LoyaltyTransaction {
  id: string;
  type: LoyaltyTransactionType;
  /** Signed: positive adds points, negative takes them. */
  points: number;
  /** The client's balance after this entry (the running sum of the ledger). */
  balanceAfter: number;
  invoice: { id: string; number: string } | null;
  reason: string | null;
  actorName: string | null;
  businessDate: string;
  createdAt: string;
}

/** GET /loyalty/customers/:id: a client's points, derived from the ledger. */
export interface LoyaltyAccount {
  customerId: string;
  /** Σ points of the ledger. */
  balance: number;
  /** balance × point value (0 when negative). */
  balanceValue: string;
  earned: number;
  redeemed: number;
  /** Newest first. */
  transactions: LoyaltyTransaction[];
}

// =============================================================================
// Maths
// =============================================================================

/** Points for `spend` (after discounts, before tax): one per full `spendPerPoint`. */
export function pointsEarned(spend: string, spendPerPoint: string): number {
  const per = toCents(spendPerPoint);
  const cents = toCents(spend);
  if (per <= 0n || cents <= 0n) return 0;
  return Number(cents / per);
}

/**
 * Points to take back when `credited` more of a sale's `base` spend is
 * refunded, given `earned` points and `creditedBefore` refunded earlier.
 * What the client keeps is always ⌊earned × (base − credited so far) / base⌋,
 * so the reversals of several partial refunds add up to exactly `earned`
 * once the whole sale is refunded.
 */
export function pointsToReverse(
  earned: number,
  base: string,
  creditedBefore: string,
  credited: string,
): number {
  const b = toCents(base);
  if (earned <= 0 || b <= 0n) return 0;
  const clamp = (c: bigint) => (c < 0n ? 0n : c > b ? b : c);
  const before = clamp(toCents(creditedBefore));
  const after = clamp(before + toCents(credited));
  const kept = (credit: bigint) => (BigInt(earned) * (b - credit)) / b;
  return Number(kept(before) - kept(after));
}

/** `points` × `pointValue`, as money. */
export function pointsValue(points: number, pointValue: string): string {
  return fromCents(BigInt(points) * toCents(pointValue));
}

/** How many points pay `amount`, or null when it isn't a whole number of points. */
export function pointsForAmount(amount: string, pointValue: string): number | null {
  const value = toCents(pointValue);
  const cents = toCents(amount);
  if (value <= 0n || cents % value !== 0n) return null;
  return Number(cents / value);
}

/** The most money `points` can pay, capped at `due`, in whole points. */
export function maxPointsPayment(
  points: number,
  pointValue: string,
  due: string,
): { points: number; amount: string } {
  const value = toCents(pointValue);
  const dueCents = toCents(due);
  if (points <= 0 || value <= 0n || dueCents <= 0n) return { points: 0, amount: '0.00' };
  const usable = Math.min(points, Number(dueCents / value));
  return { points: usable, amount: fromCents(BigInt(usable) * value) };
}

/** `date` plus `months` calendar months; the day is clamped to the month's end (Jan 31 + 1 → Feb 28). */
export function addMonths(date: string, months: number): string {
  if (!isLocalDate(date)) throw new RangeError(`Invalid date: ${date}`);
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(Math.min(d, last))}`;
}

/** Last day of a membership of `months` starting on `startsOn` (a month from 15 Jan ends on 14 Feb). */
export const membershipEndsOn = (startsOn: string, months: number): string =>
  addDays(addMonths(startsOn, months), -1);

/** Last day a package bought on `purchasedOn` can be used, or null for no expiry. */
export const packageExpiresOn = (
  purchasedOn: string,
  validityDays: number | null,
): string | null => (validityDays ? addDays(purchasedOn, validityDays - 1) : null);

/** Whether a membership or package with this window covers `date`. */
export const coversDate = (date: string, from: string, to: string | null): boolean =>
  date >= from && (to === null || date <= to);
