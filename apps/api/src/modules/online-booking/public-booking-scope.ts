import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext, servicePrincipal } from '../../common/context/request-context.js';
import { type BookableBusiness, OnlineBookingCrossTenant } from './online-booking.cross-tenant.js';

export const ONLINE_BOOKING_SERVICE = 'online-booking';
export const ONLINE_BOOKING_ACTOR = 'Online booking';

/** Same answer for an unknown, closed or not-bookable business: nothing to learn from it. */
export const notBookable = () =>
  new NotFoundException('Online booking is not available for this business');

/**
 * Runs work for one business as the online booking service principal
 * (RequestContext.servicePrincipal): the public page, payment notices and
 * the deposit sweep reuse the request-scoped services (branches, catalogue,
 * rosters, appointments) without a signed-in user. The principal holds no
 * permissions, is confined to that business, and is recorded as "Online
 * booking" with no user in history and the audit log.
 */
@Injectable()
export class PublicBookingScope {
  constructor(private readonly crossTenant: OnlineBookingCrossTenant) {}

  /** The business behind a public slug; 404 if it can't take bookings. */
  async bySlug<T>(slug: string, work: (business: BookableBusiness) => Promise<T>): Promise<T> {
    const business = await this.crossTenant.businessBySlug(slug);
    if (!business) throw notBookable();
    return this.as(business, () => work(business));
  }

  /** A business by id (webhooks, sweeps); null result if it is not active. */
  async byId<T>(
    tenantId: string,
    work: (business: BookableBusiness) => Promise<T>,
  ): Promise<T | null> {
    const business = await this.crossTenant.businessById(tenantId);
    if (!business) return null;
    return this.as(business, () => work(business));
  }

  private as<T>(business: BookableBusiness, work: () => Promise<T>): Promise<T> {
    return RequestContext.runAs(
      servicePrincipal({
        service: ONLINE_BOOKING_SERVICE,
        displayName: ONLINE_BOOKING_ACTOR,
        tenantId: business.id,
        tenantRegion: { countryCode: business.countryCode, timezone: business.timezone },
      }),
      work,
    );
  }
}
