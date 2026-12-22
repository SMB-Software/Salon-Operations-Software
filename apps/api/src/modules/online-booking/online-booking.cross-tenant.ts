import { Injectable } from '@nestjs/common';
import { SystemPrismaService } from '../../database/system-prisma.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** An open business, as the public booking page finds it. */
export interface BookableBusiness {
  id: string;
  slug: string;
  countryCode: string;
  timezone: string;
}

/**
 * Cross-business lookups of online booking (ADR-022 pattern), on the system
 * connection: the public page arrives with a business's slug, and a payment
 * provider's notice with a deposit id, neither inside a business. They read
 * only which business it is; everything else then happens inside that
 * business through PrismaService.withTenant() (row-level security applies).
 */
@Injectable()
export class OnlineBookingCrossTenant {
  constructor(private readonly system: SystemPrismaService) {}

  /** An active business by its slug, or null (unknown, suspended, closed). */
  async businessBySlug(slug: string): Promise<BookableBusiness | null> {
    const normalised = slug.toLowerCase();
    if (!SLUG.test(normalised)) return null;
    const row = await this.system.tenant.findFirst({
      where: { slug: normalised, status: 'ACTIVE', deletedAt: null },
      select: { id: true, slug: true, countryCode: true, timezone: true },
    });
    return row;
  }

  /** An active business by id (background work and webhooks), or null. */
  async businessById(id: string): Promise<BookableBusiness | null> {
    if (!UUID.test(id)) return null;
    return this.system.tenant.findFirst({
      where: { id, status: 'ACTIVE', deletedAt: null },
      select: { id: true, slug: true, countryCode: true, timezone: true },
    });
  }

  /** Which business a deposit belongs to (salon_system may read only id, tenant and status). */
  async depositTenant(depositId: string): Promise<string | null> {
    if (!UUID.test(depositId)) return null;
    const [row] = await this.system.$queryRaw<{ tenant_id: string }[]>`
      SELECT tenant_id FROM booking_deposits WHERE id = ${depositId}::uuid`;
    return row?.tenant_id ?? null;
  }
}
