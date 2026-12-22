import { Injectable } from '@nestjs/common';
import type { AppointmentStatus } from '@salon/shared';
import type { Prisma } from '../../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

export interface BusinessContext {
  name: string;
  defaultLocale: string;
  timezone: string;
}

export interface BranchContext {
  id: string;
  name: string;
  phone: string | null;
  timezone: string;
}

export interface AppointmentContext {
  id: string;
  branchId: string;
  customerId: string | null;
  status: AppointmentStatus;
  startsAt: Date;
  createdAt: Date;
  services: string[];
  staff: string[];
}

/**
 * What a message needs to say, read in the business's transaction. A read
 * model over other modules' tables (business, branches, appointments), like
 * the reports (ADR-020): messages are composed by background jobs that have
 * no signed-in user, so the request-scoped services of those modules don't
 * apply. It never writes.
 */
@Injectable()
export class MessageContextReader {
  async business(tx: Tx, tenantId: string): Promise<BusinessContext> {
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { name: true, defaultLocale: true, timezone: true },
    });
    return tenant;
  }

  async branch(tx: Tx, tenantId: string, branchId: string): Promise<BranchContext | null> {
    const branch = await tx.branch.findFirst({
      where: { tenantId, id: branchId },
      select: { id: true, name: true, phone: true, timezone: true },
    });
    if (!branch) return null;
    const business = await this.business(tx, tenantId);
    return { ...branch, timezone: branch.timezone ?? business.timezone };
  }

  async appointment(
    tx: Tx,
    tenantId: string,
    appointmentId: string,
  ): Promise<AppointmentContext | null> {
    const row = await tx.appointment.findFirst({
      where: { tenantId, id: appointmentId },
      select: {
        id: true,
        branchId: true,
        customerId: true,
        status: true,
        startsAt: true,
        createdAt: true,
        lines: {
          orderBy: [{ startsAt: 'asc' }, { sortOrder: 'asc' }],
          select: { service: { select: { name: true } }, employee: { select: { fullName: true } } },
        },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      branchId: row.branchId,
      customerId: row.customerId,
      status: row.status,
      startsAt: row.startsAt,
      createdAt: row.createdAt,
      services: [...new Set(row.lines.map((l) => l.service.name))],
      staff: [...new Set(row.lines.map((l) => l.employee.fullName))],
    };
  }

  /**
   * Upcoming appointments with a client that start in (from, to], booked
   * before their reminder time (an appointment booked inside the window got
   * its confirmation moments ago and needs no reminder).
   */
  async remindable(
    tx: Tx,
    tenantId: string,
    from: Date,
    to: Date,
    hoursBefore: number,
  ): Promise<{ id: string; startsAt: Date }[]> {
    return tx.$queryRaw<{ id: string; startsAt: Date }[]>`
      SELECT a.id, a.starts_at AS "startsAt"
        FROM appointments a
       WHERE a.tenant_id = ${tenantId}::uuid
         AND a.status IN ('BOOKED', 'CONFIRMED')
         AND a.customer_id IS NOT NULL
         AND a.starts_at > ${from} AND a.starts_at <= ${to}
         AND a.created_at <= a.starts_at - make_interval(hours => ${hoursBefore}::int)
       ORDER BY a.starts_at
       LIMIT 2000`;
  }

  /**
   * Packages with sessions left and memberships, active, whose last day is
   * `date` (local). Expiry notices go out once, a week before.
   */
  async expiringOn(
    tx: Tx,
    tenantId: string,
    date: Date,
  ): Promise<
    {
      kind: 'package' | 'membership';
      id: string;
      customerId: string;
      branchId: string;
      name: string;
    }[]
  > {
    const packages = await tx.$queryRaw<
      { id: string; customer_id: string; branch_id: string; name: string }[]
    >`SELECT cp.id, cp.customer_id, cp.branch_id, cp.name
        FROM customer_packages cp
       WHERE cp.tenant_id = ${tenantId}::uuid AND cp.status = 'ACTIVE' AND cp.expires_on = ${date}::date
         AND EXISTS (SELECT 1 FROM customer_package_items i
                      WHERE i.tenant_id = cp.tenant_id AND i.customer_package_id = cp.id
                        AND i.used < i.quantity)
       LIMIT 2000`;
    const memberships = await tx.$queryRaw<
      { id: string; customer_id: string; branch_id: string; name: string }[]
    >`SELECT m.id, m.customer_id, m.branch_id, m.plan_name AS name
        FROM customer_memberships m
       WHERE m.tenant_id = ${tenantId}::uuid AND m.status = 'ACTIVE' AND m.ends_on = ${date}::date
       LIMIT 2000`;
    return [
      ...packages.map((p) => ({
        kind: 'package' as const,
        id: p.id,
        customerId: p.customer_id,
        branchId: p.branch_id,
        name: p.name,
      })),
      ...memberships.map((m) => ({
        kind: 'membership' as const,
        id: m.id,
        customerId: m.customer_id,
        branchId: m.branch_id,
        name: m.name,
      })),
    ];
  }

  /** Active products at or below their reorder level, per live branch (BR-I4). */
  async lowStock(
    tx: Tx,
    tenantId: string,
  ): Promise<
    {
      branchId: string;
      branchName: string;
      products: { name: string; quantity: string; unit: string }[];
    }[]
  > {
    const rows = await tx.$queryRaw<
      { branch_id: string; branch_name: string; name: string; quantity: string; unit: string }[]
    >`SELECT br.id AS branch_id, br.name AS branch_name, p.name,
             COALESCE(b.quantity, 0)::text AS quantity, p.unit::text AS unit
        FROM branches br
        CROSS JOIN products p
        LEFT JOIN stock_balances b
          ON b.tenant_id = p.tenant_id AND b.product_id = p.id AND b.branch_id = br.id
       WHERE br.tenant_id = ${tenantId}::uuid AND br.deleted_at IS NULL AND br.status = 'ACTIVE'
         AND p.tenant_id = br.tenant_id AND p.is_active
         AND COALESCE(b.reorder_level, p.reorder_level) IS NOT NULL
         AND COALESCE(b.quantity, 0) <= COALESCE(b.reorder_level, p.reorder_level)
       ORDER BY br.name, p.name
       LIMIT 1000`;
    const byBranch = new Map<
      string,
      {
        branchId: string;
        branchName: string;
        products: { name: string; quantity: string; unit: string }[];
      }
    >();
    for (const r of rows) {
      const entry = byBranch.get(r.branch_id) ?? {
        branchId: r.branch_id,
        branchName: r.branch_name,
        products: [],
      };
      entry.products.push({ name: r.name, quantity: r.quantity, unit: r.unit });
      byBranch.set(r.branch_id, entry);
    }
    return [...byBranch.values()];
  }
}

/** "Tue, 22 Dec 2026" in the client's language, in the branch's timezone. */
export function formatDate(instant: Date, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(instant);
}

/** "10:30 am" in the client's language and the branch's timezone. */
export function formatTime(instant: Date, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' }).format(
    instant,
  );
}

/** A local date column (UTC midnight) as a date in the client's language. */
export function formatLocalDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
