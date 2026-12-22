import { messageLinkKey, UnsubscribeLinks } from './unsubscribe-links.js';

const target = {
  tenantId: '0190a1b2-0000-7000-8000-00000000000a',
  customerId: '0190a1b2-0000-7000-8000-00000000000b',
  channel: 'EMAIL' as const,
};

describe('UnsubscribeLinks', () => {
  const links = new UnsubscribeLinks(messageLinkKey(undefined, 'jwt-secret'), 'https://app.test');

  it('round-trips a signed token through the web app link', () => {
    const url = new URL(links.url(target));
    expect(url.origin + url.pathname).toBe('https://app.test/unsubscribe');
    expect(links.verify(url.searchParams.get('token')!)).toEqual(target);
  });

  it('rejects tampered, foreign and malformed tokens', () => {
    const token = links.token(target);
    const other = target.customerId.replace(/b$/, 'c');
    expect(links.verify(token.replace(target.customerId, other))).toBeNull();
    expect(links.verify(token.replace('.EMAIL.', '.SMS.'))).toBeNull();
    expect(links.verify(`${token}x`)).toBeNull();
    expect(links.verify('u1.a.b.EMAIL.sig')).toBeNull();
    expect(links.verify('')).toBeNull();
    const elsewhere = new UnsubscribeLinks(
      messageLinkKey('another-secret-32-characters-long!', 'x'),
      'https://app.test',
    );
    expect(elsewhere.verify(token)).toBeNull();
  });

  it('derives its key from the JWT secret without using it directly', () => {
    expect(messageLinkKey(undefined, 'jwt-secret').equals(Buffer.from('jwt-secret'))).toBe(false);
    expect(messageLinkKey('configured', 'jwt-secret').equals(Buffer.from('configured'))).toBe(true);
  });
});
