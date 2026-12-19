import { Prisma } from '../../generated/prisma/client.js';
import { REDACTED, diffSnapshots, toSnapshot } from './audit-snapshot.js';

describe('toSnapshot', () => {
  it('redacts secret-looking keys at any depth', () => {
    expect(
      toSnapshot({
        email: 'a@b.lk',
        passwordHash: 'argon',
        nested: { refreshToken: 'abc', apiKey: 'k', name: 'x' },
      }),
    ).toEqual({
      email: 'a@b.lk',
      passwordHash: REDACTED,
      nested: { refreshToken: REDACTED, apiKey: REDACTED, name: 'x' },
    });
  });

  it('serialises dates and decimals as strings', () => {
    expect(
      toSnapshot({
        at: new Date('2026-12-19T00:00:00.000Z'),
        rate: new Prisma.Decimal('10.5'),
      }),
    ).toEqual({ at: '2026-12-19T00:00:00.000Z', rate: '10.5' });
  });
});

describe('diffSnapshots', () => {
  it('keeps only changed fields', () => {
    expect(
      diffSnapshots({ name: 'Old', code: 'A1', city: null }, { name: 'New', code: 'A1' }),
    ).toEqual({ before: { name: 'Old' }, after: { name: 'New' } });
  });

  it('ignores keys the update did not set', () => {
    expect(diffSnapshots({ name: 'Same' }, { name: 'Same', city: undefined })).toBeNull();
  });

  it('compares arrays and decimals by value', () => {
    expect(
      diffSnapshots(
        { permissions: ['a', 'b'], rate: new Prisma.Decimal('10') },
        { permissions: ['a', 'b'], rate: new Prisma.Decimal('10') },
      ),
    ).toBeNull();
    expect(diffSnapshots({ permissions: ['a'] }, { permissions: ['a', 'b'] })).toEqual({
      before: { permissions: ['a'] },
      after: { permissions: ['a', 'b'] },
    });
  });
});
