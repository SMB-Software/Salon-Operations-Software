import { contains, type Interval, overlaps } from '@salon/shared';

/**
 * The availability engine: a pure function, so every rule is unit-tested
 * without a database (docs/15 Phase 2 testing).
 *
 * Given when the branch is open, when each person works and is already
 * booked, and when each resource is taken, it finds start times at which a
 * sequence of services can be performed back to back:
 *
 *  - every service lies inside one opening window;
 *  - its employee works for the whole service and is free (including from
 *    earlier services of the same sequence), and performs the service (no
 *    skills recorded = performs anything);
 *  - if the service needs a resource, one of the allowed resources is free;
 *  - a requested employee is used as given; otherwise the employee of the
 *    previous service is preferred (clients like one stylist), then calendar
 *    order;
 *  - start times step every `stepMinutes` from the start of each window, and
 *    never start before `notBefore`.
 *
 * The result is advice for the booking screen: the database still has the
 * last word on overlaps when the booking is saved.
 */

export interface EngineStaff {
  id: string;
  /** Empty: performs every service. */
  serviceIds: ReadonlySet<string>;
  working: readonly Interval[];
  busy: readonly Interval[];
}

export interface EngineResource {
  id: string;
  busy: readonly Interval[];
}

export interface EngineItem {
  serviceId: string;
  durationMinutes: number;
  /** A specific employee, or null for "anyone suitable". */
  employeeId: string | null;
  /** Allowed resources; empty when the service needs none. */
  resourceIds: readonly string[];
}

export interface EngineInput {
  /** When the branch takes bookings that day (opening hours minus closures). */
  open: readonly Interval[];
  staff: readonly EngineStaff[];
  resources: readonly EngineResource[];
  items: readonly EngineItem[];
  stepMinutes: number;
  notBefore?: Date;
  limit?: number;
}

export interface EnginePlacement {
  serviceId: string;
  employeeId: string;
  resourceId: string | null;
  start: Date;
  end: Date;
}

export interface EngineSlot {
  start: Date;
  end: Date;
  items: EnginePlacement[];
}

const MINUTE = 60_000;

export function findSlots(input: EngineInput): EngineSlot[] {
  const { items, stepMinutes } = input;
  if (!items.length || stepMinutes <= 0) return [];
  const total = items.reduce((sum, i) => sum + i.durationMinutes, 0) * MINUTE;
  const limit = input.limit ?? 200;
  const slots: EngineSlot[] = [];

  for (const window of input.open) {
    for (
      let t = window.start.getTime();
      t + total <= window.end.getTime() && slots.length < limit;
      t += stepMinutes * MINUTE
    ) {
      const start = new Date(t);
      if (input.notBefore && start < input.notBefore) continue;
      const placed = place(input, start);
      if (placed) slots.push({ start, end: new Date(t + total), items: placed });
    }
  }
  return slots;
}

/** Places the whole sequence starting at `start`, or returns null. */
export function place(input: EngineInput, start: Date): EnginePlacement[] | null {
  const placements: EnginePlacement[] = [];
  let cursor = start.getTime();
  for (const item of input.items) {
    const slot = { start: new Date(cursor), end: new Date(cursor + item.durationMinutes * MINUTE) };
    const previous = placements.at(-1)?.employeeId;
    const candidates = item.employeeId
      ? input.staff.filter((s) => s.id === item.employeeId)
      : [...input.staff].sort((a, b) => Number(b.id === previous) - Number(a.id === previous));

    let chosen: EnginePlacement | null = null;
    for (const person of candidates) {
      if (!canPerform(person, item.serviceId)) continue;
      if (!person.working.some((w) => contains(w, slot))) continue;
      if (person.busy.some((b) => overlaps(b, slot))) continue;
      if (placements.some((p) => p.employeeId === person.id && overlaps(p, slot))) continue;

      let resourceId: string | null = null;
      if (item.resourceIds.length) {
        const free = item.resourceIds.find((id) => {
          const resource = input.resources.find((r) => r.id === id);
          return (
            resource &&
            !resource.busy.some((b) => overlaps(b, slot)) &&
            !placements.some((p) => p.resourceId === id && overlaps(p, slot))
          );
        });
        if (!free) return null; // no resource free: no employee choice can fix it
        resourceId = free;
      }
      chosen = { serviceId: item.serviceId, employeeId: person.id, resourceId, ...slot };
      break;
    }
    if (!chosen) return null;
    placements.push(chosen);
    cursor = slot.end.getTime();
  }
  return placements;
}

export const canPerform = (person: Pick<EngineStaff, 'serviceIds'>, serviceId: string): boolean =>
  person.serviceIds.size === 0 || person.serviceIds.has(serviceId);
