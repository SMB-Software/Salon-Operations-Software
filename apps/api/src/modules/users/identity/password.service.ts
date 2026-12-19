import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@salon/shared';
import { businessRule } from '../../../common/errors/reasoned.exception.js';
import { COMMON_PASSWORDS } from './common-passwords.js';

/**
 * argon2id with the OWASP baseline parameters (m=19 MiB, t=2, p=1).
 * Argon2id is the library's default algorithm; the unit test asserts it.
 */
const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

/**
 * A real hash of a random value, used when the account does not exist so a
 * failed sign-in costs the same time either way (no account enumeration by timing).
 */
let dummyHash: Promise<string> | undefined;

export type PasswordProblem = 'TOO_SHORT' | 'TOO_LONG' | 'TOO_COMMON' | 'CONTAINS_EMAIL';

/**
 * Password hashing and policy (docs/13-security-guidelines.md): at least 10
 * characters, not a common password, not built from the email address. No
 * composition rules and no forced rotation.
 */
@Injectable()
export class PasswordService {
  hash(password: string): Promise<string> {
    return hash(password, ARGON2_OPTIONS);
  }

  /** Constant-work verification: always computes one argon2 hash. */
  async verify(passwordHash: string | null, password: string): Promise<boolean> {
    if (!passwordHash) {
      dummyHash ??= hash(`dummy-${Math.random()}`, ARGON2_OPTIONS);
      await verify(await dummyHash, password).catch(() => false);
      return false;
    }
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /** The policy problem with `password`, or null when it is acceptable. */
  check(password: string, email?: string): PasswordProblem | null {
    if (password.length < PASSWORD_MIN_LENGTH) return 'TOO_SHORT';
    if (password.length > PASSWORD_MAX_LENGTH) return 'TOO_LONG';
    const normalised = password.toLowerCase();
    if (COMMON_PASSWORDS.has(normalised) || /^(.)\1+$/.test(normalised)) return 'TOO_COMMON';
    const local = email?.split('@')[0]?.toLowerCase();
    if (local && local.length >= 4 && normalised.includes(local)) return 'CONTAINS_EMAIL';
    return null;
  }

  /** 422 with reason WEAK_PASSWORD (and a specific message) when the policy fails. */
  assertAcceptable(password: string, email?: string): void {
    const problem = this.check(password, email);
    if (!problem) return;
    const messages: Record<PasswordProblem, string> = {
      TOO_SHORT: `Use at least ${PASSWORD_MIN_LENGTH} characters`,
      TOO_LONG: `Use at most ${PASSWORD_MAX_LENGTH} characters`,
      TOO_COMMON: 'This password is too common. Choose something harder to guess',
      CONTAINS_EMAIL: 'Your password should not contain your email address',
    };
    throw businessRule('WEAK_PASSWORD', messages[problem]);
  }
}
