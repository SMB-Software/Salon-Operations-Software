import { ForbiddenException, Injectable } from '@nestjs/common';
import { TtlCache } from '../../../common/cache/ttl-cache.js';
import { businessRule } from '../../../common/errors/reasoned.exception.js';
import { AppConfigService } from '../../../config/app-config.service.js';
import { SystemPrismaService } from '../../../database/system-prisma.service.js';
import type { User } from '../../../generated/prisma/client.js';
import { type AuditActor, AuditService } from '../../audit/audit.service.js';
import { MailService } from '../../mail/mail.service.js';
import { IdentityService, normaliseEmail } from './identity.service.js';
import { PasswordService } from './password.service.js';
import { INVALID_TOKEN_MESSAGE, VerificationTokensService } from './verification-tokens.service.js';

const actorOf = (user: User): AuditActor => ({
  userId: user.id,
  fullName: user.fullName || null,
  email: user.email,
});

/**
 * Account lifecycle flows reached from emailed links: sign-up, password reset
 * and email verification, plus password change.
 *
 * The "request" methods return nothing and behave identically whether or
 * not the address has an account (no enumeration). The emails differ, and
 * only the owner of the inbox sees them.
 */
@Injectable()
export class AccountService {
  /** "You already have an account" mails: at most one per address per 10 minutes. */
  private readonly accountExistsNotices = new TtlCache<true>(10 * 60_000);

  constructor(
    private readonly system: SystemPrismaService,
    private readonly identity: IdentityService,
    private readonly tokens: VerificationTokensService,
    private readonly passwords: PasswordService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: AppConfigService,
  ) {}

  /** Step 1 of sign-up: email a link that proves the address. Always "accepted". */
  async requestSignUp(email: string): Promise<void> {
    if (!this.config.get('SIGNUP_ENABLED')) {
      throw new ForbiddenException('Self-service sign-up is disabled');
    }
    const address = normaliseEmail(email);
    const existing = await this.identity.findByEmail(address);
    if (existing && (existing.status === 'DISABLED' || existing.deletedAt)) return;

    if (existing?.passwordHash) {
      if (this.accountExistsNotices.get(address)) return;
      this.accountExistsNotices.set(address, true);
      await this.mail.sendAccountExists(address);
      return;
    }

    const user = existing ?? (await this.identity.findOrCreatePending(address, ''));
    if (!(await this.tokens.withinRateLimit(user.id, 'SIGN_UP'))) return;
    const token = await this.tokens.issue({ userId: user.id, purpose: 'SIGN_UP' });
    await this.mail.sendSignUp(address, token);
  }

  /** Step 2 of sign-up: set name and password; the account becomes active and verified. */
  async completeSignUp(token: string, fullName: string, password: string): Promise<User> {
    const pending = await this.tokens.peek(token, 'SIGN_UP');
    const user = pending && (await this.identity.findById(pending.userId));
    if (!user || user.passwordHash || user.status === 'DISABLED' || user.deletedAt) {
      throw businessRule('INVALID_TOKEN', INVALID_TOKEN_MESSAGE);
    }
    this.passwords.assertAcceptable(password, user.email);
    const passwordHash = await this.passwords.hash(password);

    const activated = await this.system.transaction(async (tx) => {
      await this.tokens.consume(token, 'SIGN_UP', tx);
      const now = new Date();
      const updated = await tx.user.update({
        where: { id: user.id },
        data: {
          fullName,
          passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: user.emailVerifiedAt ?? now,
          passwordChangedAt: now,
        },
      });
      await this.audit.record(tx, {
        action: 'user.signed-up',
        entityType: 'user',
        entityId: user.id,
        tenantId: null,
        actor: actorOf(updated),
      });
      return updated;
    });
    await this.tokens.revokeOutstanding(user.id, 'SIGN_UP');
    return activated;
  }

  /** Emails a reset link to active accounts. Always "accepted". */
  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.identity.findByEmail(email);
    if (!user || user.status !== 'ACTIVE' || user.deletedAt || !user.passwordHash) return;
    if (!(await this.tokens.withinRateLimit(user.id, 'PASSWORD_RESET'))) return;
    const token = await this.tokens.issue({ userId: user.id, purpose: 'PASSWORD_RESET' });
    await this.mail.sendPasswordReset(user.email, token);
  }

  /**
   * Sets a new password from a reset link. Clears the lockout and verifies
   * the email (the link proved it). The caller revokes every session.
   */
  async resetPassword(token: string, password: string): Promise<User> {
    const pending = await this.tokens.peek(token, 'PASSWORD_RESET');
    const user = pending && (await this.identity.findById(pending.userId));
    if (!user || user.status !== 'ACTIVE' || user.deletedAt) {
      throw businessRule('INVALID_TOKEN', INVALID_TOKEN_MESSAGE);
    }
    this.passwords.assertAcceptable(password, user.email);
    const passwordHash = await this.passwords.hash(password);

    const updated = await this.system.transaction(async (tx) => {
      await this.tokens.consume(token, 'PASSWORD_RESET', tx);
      const now = new Date();
      const result = await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordChangedAt: now,
          failedSignInCount: 0,
          lockedUntil: null,
          emailVerifiedAt: user.emailVerifiedAt ?? now,
        },
      });
      await this.audit.record(tx, {
        action: 'user.password-reset',
        entityType: 'user',
        entityId: user.id,
        tenantId: null,
        actor: actorOf(user),
      });
      return result;
    });
    await this.tokens.revokeOutstanding(user.id, 'PASSWORD_RESET');
    return updated;
  }

  async verifyEmail(token: string): Promise<void> {
    await this.system.transaction(async (tx) => {
      const row = await this.tokens.consume(token, 'EMAIL_VERIFICATION', tx);
      const user = await tx.user.update({
        where: { id: row.userId },
        data: { emailVerifiedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: 'user.email-verified',
        entityType: 'user',
        entityId: user.id,
        tenantId: null,
        actor: actorOf(user),
      });
    });
  }

  async sendEmailVerification(userId: string): Promise<void> {
    const user = await this.identity.findById(userId);
    if (!user || user.emailVerifiedAt) return;
    if (!(await this.tokens.withinRateLimit(user.id, 'EMAIL_VERIFICATION'))) return;
    const token = await this.tokens.issue({ userId: user.id, purpose: 'EMAIL_VERIFICATION' });
    await this.mail.sendEmailVerification(user.email, token);
  }

  /** Changes the password of a signed-in user. The caller revokes their other sessions. */
  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.identity.findById(userId);
    if (!user || !(await this.passwords.verify(user.passwordHash, currentPassword))) {
      throw businessRule('WRONG_PASSWORD', 'Your current password is incorrect');
    }
    this.passwords.assertAcceptable(newPassword, user.email);
    const passwordHash = await this.passwords.hash(newPassword);
    await this.system.transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, passwordChangedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: 'user.password-changed',
        entityType: 'user',
        entityId: user.id,
        tenantId: null,
        actor: actorOf(user),
      });
    });
  }
}
