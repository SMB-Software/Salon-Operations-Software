import { describe, expect, it } from 'vitest';
import {
  BOOKING_REFERENCE_PATTERN,
  bookingWindow,
  canCancelOnline,
  depositAmount,
  depositRemaining,
  formatBookingReference,
  isWithinBookingWindow,
  suitsWaitlistWindow,
} from './booking.js';
import { zonedTimeToUtc } from './time.js';

const TZ = 'Asia/Colombo';

describe('depositAmount', () => {
  it('is nothing without a deposit, a value or a price', () => {
    expect(depositAmount('NONE', '1000', '5000.00')).toBe('0.00');
    expect(depositAmount('FIXED', null, '5000.00')).toBe('0.00');
    expect(depositAmount('PERCENT', '25', '0.00')).toBe('0.00');
  });

  it('takes a fixed amount, but never more than the booking', () => {
    expect(depositAmount('FIXED', '1000', '5000.00')).toBe('1000.00');
    expect(depositAmount('FIXED', '1000.00', '750.00')).toBe('750.00');
  });

  it('takes a share of the price, rounded half-up to the cent', () => {
    expect(depositAmount('PERCENT', '25', '4500.00')).toBe('1125.00');
    expect(depositAmount('PERCENT', '33.3333', '100.00')).toBe('33.33');
    // 12.5% of 0.20 = 0.025 → 0.03 (half-up).
    expect(depositAmount('PERCENT', '12.5', '0.20')).toBe('0.03');
    expect(depositAmount('PERCENT', '100', '2999.99')).toBe('2999.99');
  });
});

describe('booking window', () => {
  const now = zonedTimeToUtc('2026-12-22', 10 * 60, TZ); // 10:00 local
  const settings = { leadTimeMinutes: 120, horizonDays: 30 };

  it('starts after the lead time and ends on the last day of the horizon', () => {
    const window = bookingWindow(now, settings, TZ);
    expect(window.earliest.toISOString()).toBe(zonedTimeToUtc('2026-12-22', 720, TZ).toISOString());
    expect(window.firstDate).toBe('2026-12-22');
    expect(window.lastDate).toBe('2027-01-21');
  });

  it('accepts starts inside it and refuses those outside', () => {
    const at = (date: string, minute: number) => zonedTimeToUtc(date, minute, TZ);
    expect(isWithinBookingWindow(at('2026-12-22', 11 * 60), now, settings, TZ)).toBe(false);
    expect(isWithinBookingWindow(at('2026-12-22', 12 * 60), now, settings, TZ)).toBe(true);
    expect(isWithinBookingWindow(at('2027-01-21', 20 * 60), now, settings, TZ)).toBe(true);
    expect(isWithinBookingWindow(at('2027-01-22', 9 * 60), now, settings, TZ)).toBe(false);
  });

  it('moves the first day when the lead time crosses midnight', () => {
    const late = zonedTimeToUtc('2026-12-22', 23 * 60, TZ);
    expect(bookingWindow(late, settings, TZ).firstDate).toBe('2026-12-23');
  });
});

describe('canCancelOnline', () => {
  const start = new Date('2026-12-24T04:30:00Z');

  it('allows cancelling up to the cut-off, not after', () => {
    expect(canCancelOnline(start, new Date('2026-12-23T04:30:00Z'), 24)).toBe(true);
    expect(canCancelOnline(start, new Date('2026-12-23T04:31:00Z'), 24)).toBe(false);
  });

  it('with no cut-off, allows it until the start', () => {
    expect(canCancelOnline(start, new Date('2026-12-24T04:29:00Z'), 0)).toBe(true);
    expect(canCancelOnline(start, new Date('2026-12-24T04:31:00Z'), 0)).toBe(false);
  });
});

describe('depositRemaining', () => {
  it('is what was paid less what was used and paid back, never negative', () => {
    expect(depositRemaining({ amount: '1000.00', applied: '0', refunded: '0' })).toBe('1000.00');
    expect(depositRemaining({ amount: '1000.00', applied: '400.00', refunded: '0' })).toBe(
      '600.00',
    );
    expect(depositRemaining({ amount: '1000.00', applied: '400.00', refunded: '600.00' })).toBe(
      '0.00',
    );
    expect(depositRemaining({ amount: '1000.00', applied: '1200.00', refunded: '0' })).toBe('0.00');
  });
});

describe('booking references', () => {
  it('have 8 characters without look-alikes and read in two halves', () => {
    expect(BOOKING_REFERENCE_PATTERN.test('K7MQ2XPA')).toBe(true);
    expect(BOOKING_REFERENCE_PATTERN.test('K7MQ2XP0')).toBe(false);
    expect(BOOKING_REFERENCE_PATTERN.test('K7MQ2XPI')).toBe(false);
    expect(formatBookingReference('K7MQ2XPA')).toBe('K7MQ-2XPA');
  });
});

describe('suitsWaitlistWindow', () => {
  it('accepts any time without a window, and only times inside one', () => {
    expect(suitsWaitlistWindow({ fromMinute: null, toMinute: null }, 600)).toBe(true);
    expect(suitsWaitlistWindow({ fromMinute: 600, toMinute: 720 }, 600)).toBe(true);
    expect(suitsWaitlistWindow({ fromMinute: 600, toMinute: 720 }, 720)).toBe(true);
    expect(suitsWaitlistWindow({ fromMinute: 600, toMinute: 720 }, 735)).toBe(false);
    expect(suitsWaitlistWindow({ fromMinute: 600, toMinute: null }, 540)).toBe(false);
  });
});
