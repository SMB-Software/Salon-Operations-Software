import { describe, expect, it } from 'vitest';
import { formatDateTime, formatMoney, initials } from './format';

const lk = { locale: 'en-LK', currency: 'LKR', timeZone: 'Asia/Colombo' };

describe('format', () => {
  it('formats money with the tenant currency', () => {
    const text = formatMoney('2500.50', lk);
    expect(text).toContain('2,500.50');
  });

  it('formats times in the tenant timezone, not the machine timezone', () => {
    // 18:30 UTC is 00:00 the next day in Colombo (UTC+05:30).
    const text = formatDateTime('2026-12-18T18:30:00Z', lk, {
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    expect(text).toMatch(/19/);
    expect(text).toMatch(/00:00/);
  });

  it('builds initials', () => {
    expect(initials('Nimali  Perera')).toBe('NP');
    expect(initials('Kasun')).toBe('K');
  });
});
