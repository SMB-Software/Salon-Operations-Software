import { TOKEN_PATTERN, generateToken, sha256Hex } from './tokens.js';

describe('tokens', () => {
  it('generates unique 256-bit URL-safe tokens', () => {
    const a = generateToken();
    expect(a).toMatch(TOKEN_PATTERN);
    expect(generateToken()).not.toBe(a);
  });

  it('hashes to 64 hex characters', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
