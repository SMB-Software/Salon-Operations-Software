import { Prisma } from '../../generated/prisma/client.js';

/** What the database said, as far as callers need it. */
export interface DatabaseViolation {
  /** PostgreSQL SQLSTATE, e.g. "23P01" (exclusion), "23505" (unique). */
  sqlState: string;
  /** Name of the violated constraint, when PostgreSQL reported one. */
  constraint: string | null;
}

export const SQLSTATE = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  EXCLUSION_VIOLATION: '23P01',
} as const;

interface DriverCause {
  originalCode?: string;
  code?: string;
  originalMessage?: string;
  message?: string;
}

/**
 * The PostgreSQL error behind a Prisma error, or null. With the pg driver
 * adapter, constraint errors Prisma has no code for (exclusion constraints)
 * arrive as P2039 with the driver error in `meta.driverAdapterError.cause`;
 * the ones it knows (P2002, P2003) carry the same cause.
 */
export function databaseViolation(error: unknown): DatabaseViolation | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const cause = (error.meta?.driverAdapterError as { cause?: DriverCause } | undefined)?.cause;
  const sqlState =
    cause?.originalCode ??
    cause?.code ??
    /Code: `([0-9A-Z]{5})`/.exec(error.message)?.[1] ??
    (error.code === 'P2002' ? SQLSTATE.UNIQUE_VIOLATION : undefined) ??
    (error.code === 'P2003' ? SQLSTATE.FOREIGN_KEY_VIOLATION : undefined);
  if (!sqlState) return null;
  const message = cause?.originalMessage ?? cause?.message ?? error.message;
  const constraint = /constraint "([^"]+)"/.exec(message)?.[1] ?? null;
  return { sqlState, constraint };
}

export function isExclusionViolation(error: unknown, constraint?: string): boolean {
  const violation = databaseViolation(error);
  return (
    violation?.sqlState === SQLSTATE.EXCLUSION_VIOLATION &&
    (!constraint || violation.constraint === constraint)
  );
}

export function isUniqueViolation(error: unknown): boolean {
  return databaseViolation(error)?.sqlState === SQLSTATE.UNIQUE_VIOLATION;
}

export function isForeignKeyViolation(error: unknown): boolean {
  return databaseViolation(error)?.sqlState === SQLSTATE.FOREIGN_KEY_VIOLATION;
}
