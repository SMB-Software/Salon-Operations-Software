import { randomInt } from 'node:crypto';

/** Digits of the running number in printed document numbers (000123). */
const NUMBER_WIDTH = 6;

/** Prefix of credit note numbers; invoices use the business or branch prefix. */
export const CREDIT_NOTE_PREFIX = 'CN';

/** "INV" + "COL07" + 123 → "INV-COL07-000123". */
export function formatDocumentNumber(prefix: string, branchCode: string, n: number): string {
  return `${prefix}-${branchCode}-${String(n).padStart(NUMBER_WIDTH, '0')}`;
}

/** Without look-alikes (0/O, 1/I/L), so a code read over the phone is typed right. */
const VOUCHER_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const VOUCHER_CODE_LENGTH = 12;

/** A random gift voucher code: 12 characters, ~59 bits. */
export function generateVoucherCode(): string {
  let code = '';
  for (let i = 0; i < VOUCHER_CODE_LENGTH; i += 1) {
    code += VOUCHER_ALPHABET[randomInt(VOUCHER_ALPHABET.length)];
  }
  return code;
}

/** What a person typed ("abcd-efgh 2345") → the stored form ("ABCDEFGH2345"). */
export const normaliseVoucherCode = (input: string): string =>
  input.toUpperCase().replace(/[^A-Z0-9]/g, '');
