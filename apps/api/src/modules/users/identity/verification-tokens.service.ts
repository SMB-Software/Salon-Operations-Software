import { Injectable } from '@nestjs/common';
import { TOKEN_PATTERN, generateToken, sha256Hex } from '../../../common/crypto/tokens.js';
import { businessRule } from '../../../common/errors/reasoned.exception.js';
import { SystemPrismaService } from '../../../database/system-prisma.service.js';
import type { VerificationPurpose, VerificationToken } from '../../../generated/prisma/client.js';

/** Lifetimes from docs/13-security-guidelines.md. */
const TTL_MS: Record<VerificationPurpose, number> = {
  SIGN_UP: 24 * 60 * 60_000,
  EMAIL_VERIFICATION: 24 * 60 * 60_000,
  PASSWORD_RESET: 30 * 60_000,
  INVITATION: 72 * 60 * 60_000,
};

/** At most this many emails of one purpose per user per hour (mail-bombing guard). */
const MAX_PER_HOUR = 3;

export const INVALID_TOKEN_MESSAGE = 'This link is invalid or has expired';

/**
 * Single-use emailed tokens. Only the SHA-256 hash is stored; the token
 * itself exists in the email and nowhere else. System client only: tokens
 * are looked up before anyone is authenticated.
 */
@Injectable()
export class VerificationTokensService {
  constructor(private readonly system: SystemPrismaService) {}

  async issue(input: {
    userId: string;
    purpose: VerificationPurpose;
    tenantId?: string | null;
    createdById?: string | null;
  }): Promise<string> {
    const token = generateToken();
    await this.system.verificationToken.create({
      data: {
        userId: input.userId,
        purpose: input.purpose,
        tenantId: input.tenantId ?? null,
        createdById: input.createdById ?? null,
        tokenHash: sha256Hex(token),
        expiresAt: new Date(Date.now() + TTL_MS[input.purpose]),
      },
    });
    return token;
  }

  /** Whether another email of this purpose may be sent to the user now. */
  async withinRateLimit(userId: string, purpose: VerificationPurpose): Promise<boolean> {
    const recent = await this.system.verificationToken.count({
      where: { userId, purpose, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
    });
    return recent < MAX_PER_HOUR;
  }

  /** The unconsumed, unexpired token row, or null. Does not consume it. */
  async peek(token: string, purpose: VerificationPurpose): Promise<VerificationToken | null> {
    if (!TOKEN_PATTERN.test(token)) return null;
    const row = await this.system.verificationToken.findUnique({
      where: { tokenHash: sha256Hex(token) },
    });
    if (!row || row.purpose !== purpose || row.consumedAt || row.expiresAt <= new Date()) {
      return null;
    }
    return row;
  }

  /**
   * Atomically marks the token used and returns it. 400 (INVALID_TOKEN) when
   * it is unknown, used, expired or for another purpose. Two concurrent
   * requests with the same token: exactly one wins.
   */
  async consume(
    token: string,
    purpose: VerificationPurpose,
    tx: Pick<SystemPrismaService, 'verificationToken'> = this.system,
  ): Promise<VerificationToken> {
    const invalid = businessRule('INVALID_TOKEN', INVALID_TOKEN_MESSAGE);
    if (!TOKEN_PATTERN.test(token)) throw invalid;
    const tokenHash = sha256Hex(token);
    const now = new Date();
    const { count } = await tx.verificationToken.updateMany({
      where: { tokenHash, purpose, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (count !== 1) throw invalid;
    return tx.verificationToken.findUniqueOrThrow({ where: { tokenHash } });
  }

  /** Voids outstanding tokens (e.g. older invitations when one is resent). */
  async revokeOutstanding(
    userId: string,
    purpose: VerificationPurpose,
    tenantId?: string,
  ): Promise<void> {
    await this.system.verificationToken.updateMany({
      where: {
        userId,
        purpose,
        consumedAt: null,
        ...(tenantId ? { tenantId } : {}),
      },
      data: { consumedAt: new Date() },
    });
  }
}
