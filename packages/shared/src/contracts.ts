/**
 * Response contracts of the Phase 1 API, shared with the web app.
 *
 * The API's response DTO classes implement these interfaces, so a change on
 * either side fails the typecheck of the other. Timestamps are ISO 8601 UTC
 * strings; decimals are strings (docs/11-api-standards.md).
 */
import type { PlatformRoleKey } from './roles.js';

// -----------------------------------------------------------------------------
// Auth
// -----------------------------------------------------------------------------

export type BranchAccess = 'ALL' | string[];

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  preferredLocale: string | null;
  emailVerified: boolean;
  platformRole: PlatformRoleKey | null;
}

/** A business the user can switch to. */
export interface TenantOption {
  id: string;
  name: string;
  slug: string;
  /** Names of the user's roles in that business. */
  roles: string[];
}

export interface ActiveTenant {
  id: string;
  name: string;
  slug: string;
  countryCode: string;
  currencyCode: string;
  timezone: string;
  defaultLocale: string;
}

export interface BranchOption {
  id: string;
  name: string;
  code: string;
  timezone: string | null;
}

/** GET /auth/me: everything the UI needs to build itself for the signed-in user. */
export interface MeResponse {
  user: SessionUser;
  tenants: TenantOption[];
  activeTenant: ActiveTenant | null;
  /** Tenant permissions in the active tenant plus platform permissions. */
  permissions: string[];
  branchAccess: BranchAccess;
  /** Active branches the user may act in (for the branch switcher). */
  branches: BranchOption[];
}

/** Returned by every endpoint that signs in or changes the access token. */
export interface AuthTokenResponse {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  me: MeResponse;
}

export interface AcceptInvitePreview {
  email: string;
  fullName: string;
  tenantName: string;
  /** False when the person already has an account: they accept, then sign in. */
  requiresPassword: boolean;
}

export interface AcceptInviteResponse {
  tenantName: string;
  /** Present when accepting also signed the person in (new account). */
  auth: AuthTokenResponse | null;
}

/** 202 responses of the enumeration-safe flows. */
export interface AcceptedResponse {
  message: string;
}

// -----------------------------------------------------------------------------
// Tenancy
// -----------------------------------------------------------------------------

export type TenantStatus = 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
export type BranchStatus = 'ACTIVE' | 'INACTIVE';

export interface TenantProfile {
  id: string;
  name: string;
  slug: string;
  legalName: string | null;
  status: TenantStatus;
  countryCode: string;
  currencyCode: string;
  timezone: string;
  defaultLocale: string;
  createdAt: string;
  updatedAt: string;
}

export interface OnboardingDefaults {
  countryCode: string;
  currencyCode: string;
  timezone: string;
  defaultLocale: string;
  supportedLocales: string[];
}

export interface BusinessSettings {
  email: string | null;
  phone: string | null;
  website: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  registrationNumber: string | null;
  taxRegistrationNumber: string | null;
  invoicePrefix: string;
  invoiceFooter: string | null;
  /** Percentage as a decimal string ("10.0000"), or null. */
  serviceChargeRate: string | null;
  pricesIncludeTax: boolean;
  brandColor: string | null;
  timeFormat: 'H12' | 'H24' | null;
  weekStartsOn: number;
  updatedAt: string;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  status: BranchStatus;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  timezone: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BranchSettings {
  branchId: string;
  invoicePrefix: string | null;
  invoiceFooter: string | null;
  serviceChargeRate: string | null;
  updatedAt: string | null;
}

// -----------------------------------------------------------------------------
// Access control
// -----------------------------------------------------------------------------

export interface PermissionInfo {
  key: string;
  description: string;
  /** Resource part of the key ("branches" for "branches.view"), for grouping. */
  group: string;
}

export interface RoleSummary {
  id: string;
  key: string;
  name: string;
}

export interface Role extends RoleSummary {
  description: string | null;
  isSystem: boolean;
  /** The Business Owner role: holds every permission; its permissions can't be edited. */
  isOwner: boolean;
  permissions: string[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

// -----------------------------------------------------------------------------
// Members
// -----------------------------------------------------------------------------

export type MembershipStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED';

export interface Member {
  userId: string;
  email: string;
  fullName: string;
  status: MembershipStatus;
  roles: RoleSummary[];
  allBranches: boolean;
  branches: { id: string; name: string; code: string }[];
  invitedAt: string | null;
  joinedAt: string | null;
  lastLoginAt: string | null;
}

// -----------------------------------------------------------------------------
// Audit
// -----------------------------------------------------------------------------

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: { userId: string | null; name: string | null; email: string | null };
  before: unknown;
  after: unknown;
  metadata: unknown;
  requestId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// Platform
// -----------------------------------------------------------------------------

export interface PlatformTenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  statusReason: string | null;
  statusChangedAt: string | null;
  countryCode: string;
  currencyCode: string;
  memberCount: number;
  branchCount: number;
  owners: { fullName: string; email: string }[];
  createdAt: string;
}
