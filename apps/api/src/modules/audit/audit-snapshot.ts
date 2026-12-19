/**
 * Helpers that turn entities into audit snapshots: JSON-safe values, secrets
 * redacted, and only the fields that changed.
 */

const SECRET_KEY = /pass(word)?|secret|token|hash|credential|api[-_]?key/i;
export const REDACTED = '[REDACTED]';

export type Snapshot = Record<string, unknown>;

/** Converts Dates, Decimals and nested values to JSON and redacts secret-looking keys. */
export function toSnapshot(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toSnapshot);
  if (typeof value === 'object') {
    // Prisma Decimal and similar value objects serialise themselves.
    if ('toJSON' in value && typeof value.toJSON === 'function') {
      return (value as { toJSON(): unknown }).toJSON();
    }
    const out: Snapshot = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = SECRET_KEY.test(key) ? REDACTED : toSnapshot(inner);
    }
    return out;
  }
  if (typeof value === 'bigint') return value.toString();
  return value;
}

/**
 * The fields of `after` whose value differs from `before`, as two snapshots
 * holding only those fields. Keys absent from `after` are ignored, so a PATCH
 * body can be passed directly. Returns null when nothing changed.
 */
export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
): { before: Snapshot; after: Snapshot } | null {
  const changedBefore: Snapshot = {};
  const changedAfter: Snapshot = {};
  for (const key of Object.keys(after)) {
    if (after[key] === undefined) continue;
    const previous = toSnapshot(before[key]);
    const next = toSnapshot(after[key]);
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      changedBefore[key] = previous;
      changedAfter[key] = next;
    }
  }
  return Object.keys(changedAfter).length ? { before: changedBefore, after: changedAfter } : null;
}
