import { createHash, randomBytes } from 'node:crypto';

/** 256-bit random token, URL-safe (refresh tokens, emailed links). */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 hex digest. Tokens are stored only in this form. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Tokens we issue are 43 base64url characters; anything else is rejected before hashing. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
