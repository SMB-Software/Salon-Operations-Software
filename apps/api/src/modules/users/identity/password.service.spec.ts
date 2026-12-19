import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const passwords = new PasswordService();

  it('hashes with argon2id at the OWASP baseline and verifies', async () => {
    const hash = await passwords.hash('correct horse battery');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await passwords.verify(hash, 'correct horse battery')).toBe(true);
    expect(await passwords.verify(hash, 'wrong horse battery')).toBe(false);
  });

  it('returns false (after doing the same work) when there is no hash', async () => {
    expect(await passwords.verify(null, 'anything at all')).toBe(false);
  });

  it('treats a malformed stored hash as a mismatch', async () => {
    expect(await passwords.verify('not-a-hash', 'anything at all')).toBe(false);
  });

  it.each([
    ['short1234', 'TOO_SHORT'],
    ['x'.repeat(129), 'TOO_LONG'],
    ['Password123', 'TOO_COMMON'],
    ['aaaaaaaaaaaa', 'TOO_COMMON'],
    ['nimal.perera-2026', 'CONTAINS_EMAIL'],
    ['saffron lagoon 42', null],
  ])('check(%s) → %s', (password, problem) => {
    expect(passwords.check(password, 'nimal.perera@salon.lk')).toBe(problem);
  });

  it('rejects weak passwords with reason WEAK_PASSWORD', () => {
    expect(() => passwords.assertAcceptable('qwertyuiop')).toThrow(/too common/);
  });
});
