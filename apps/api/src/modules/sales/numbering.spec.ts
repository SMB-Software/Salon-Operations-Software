import {
  formatDocumentNumber,
  generateVoucherCode,
  normaliseVoucherCode,
  VOUCHER_CODE_LENGTH,
} from './numbering.js';

describe('document numbers', () => {
  it('pads the running number', () => {
    expect(formatDocumentNumber('INV', 'COL07', 123)).toBe('INV-COL07-000123');
    expect(formatDocumentNumber('CN', 'MAIN', 1_234_567)).toBe('CN-MAIN-1234567');
  });
});

describe('gift voucher codes', () => {
  it('generates 12 unambiguous characters', () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateVoucherCode();
      expect(code).toHaveLength(VOUCHER_CODE_LENGTH);
      expect(code).toMatch(/^[A-Z2-9]+$/);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });

  it('accepts codes typed with spaces, dashes and lower case', () => {
    expect(normaliseVoucherCode('abcd-efgh 2345')).toBe('ABCDEFGH2345');
  });
});
