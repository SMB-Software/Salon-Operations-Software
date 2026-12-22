import { BookingLinks, bookingLinkKey } from './booking-links.js';

const tenantId = '0193f9b2-7c1a-7d3e-8f00-000000000001';
const onlineBookingId = '0193f9b2-7c1a-7d3e-8f00-000000000002';

describe('BookingLinks', () => {
  const links = new BookingLinks(bookingLinkKey(undefined, 'j'.repeat(32)), 'https://app.example');

  it('round-trips a booking through its token', () => {
    const token = links.token({ tenantId, onlineBookingId });
    expect(links.verify(token)).toEqual({ tenantId, onlineBookingId });
    expect(links.url('glow-salon', token)).toBe(
      `https://app.example/book/glow-salon/booking?t=${encodeURIComponent(token)}`,
    );
  });

  it('refuses tokens that were changed, truncated or signed with another key', () => {
    const token = links.token({ tenantId, onlineBookingId });
    const other = tenantId.replace(/1$/, '9');
    expect(links.verify(token.replace(tenantId, other))).toBeNull();
    expect(links.verify(token.slice(0, -1))).toBeNull();
    expect(links.verify('b1.not-a-uuid.x.y')).toBeNull();
    const elsewhere = new BookingLinks(bookingLinkKey('s'.repeat(32), 'unused'), 'https://x');
    expect(elsewhere.verify(token)).toBeNull();
  });

  it('derives its key from the JWT secret without using the secret itself', () => {
    const key = bookingLinkKey(undefined, 'j'.repeat(32));
    expect(key.toString()).not.toContain('j'.repeat(32));
    expect(key.equals(bookingLinkKey(undefined, 'j'.repeat(32)))).toBe(true);
  });
});
