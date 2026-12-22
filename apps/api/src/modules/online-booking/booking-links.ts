import { createHmac, timingSafeEqual } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface BookingLinkTarget {
  tenantId: string;
  onlineBookingId: string;
}

/** The signing key: BOOKING_LINK_SECRET, else derived from the JWT secret (never the secret itself). */
export function bookingLinkKey(configured: string | undefined, jwtSecret: string): Buffer {
  return configured
    ? Buffer.from(configured)
    : createHmac('sha256', jwtSecret).update('salon:booking-links:v1').digest();
}

/**
 * The client's private link to an online booking: it shows the booking and
 * cancels it (within the business's policy). The token names the business
 * and the booking, signed with HMAC-SHA256, so nothing secret is stored and a
 * guessed reference opens nothing. It lasts as long as the booking.
 */
export class BookingLinks {
  constructor(
    private readonly key: Buffer,
    private readonly webAppUrl: string,
  ) {}

  token(target: BookingLinkTarget): string {
    const payload = `b1.${target.tenantId}.${target.onlineBookingId}`;
    return `${payload}.${this.sign(payload)}`;
  }

  /** The page of the booking in the web app. */
  url(slug: string, token: string): string {
    const url = new URL(`/book/${encodeURIComponent(slug)}/booking`, this.webAppUrl);
    url.searchParams.set('t', token);
    return url.toString();
  }

  /** The target of a valid token, or null. */
  verify(token: string): BookingLinkTarget | null {
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'b1') return null;
    const [, tenantId, onlineBookingId, signature] = parts as [string, string, string, string];
    if (!UUID.test(tenantId) || !UUID.test(onlineBookingId)) return null;
    const expected = Buffer.from(this.sign(parts.slice(0, 3).join('.')));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { tenantId, onlineBookingId };
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url').slice(0, 32);
  }
}
