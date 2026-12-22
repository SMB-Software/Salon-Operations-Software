import { createHmac, timingSafeEqual } from 'node:crypto';
import { MESSAGE_CHANNELS, type MessageChannel } from '@salon/shared';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface UnsubscribeTarget {
  tenantId: string;
  customerId: string;
  channel: MessageChannel;
}

/** The signing key: MESSAGE_LINK_SECRET, else derived from the JWT secret (never the secret itself). */
export function messageLinkKey(configured: string | undefined, jwtSecret: string): Buffer {
  return configured
    ? Buffer.from(configured)
    : createHmac('sha256', jwtSecret).update('salon:message-links:v1').digest();
}

/**
 * Unsubscribe links in marketing emails (PDPA: withdrawing consent is as easy
 * as giving it). The token names the business, the client and the channel,
 * signed with HMAC-SHA256; it does not expire, like the consent it withdraws.
 * Holding it only ever turns marketing off.
 */
export class UnsubscribeLinks {
  constructor(
    private readonly key: Buffer,
    private readonly webAppUrl: string,
  ) {}

  token(target: UnsubscribeTarget): string {
    const payload = `u1.${target.tenantId}.${target.customerId}.${target.channel}`;
    return `${payload}.${this.sign(payload)}`;
  }

  url(target: UnsubscribeTarget): string {
    const url = new URL('/unsubscribe', this.webAppUrl);
    url.searchParams.set('token', this.token(target));
    return url.toString();
  }

  /** The target of a valid token, or null. */
  verify(token: string): UnsubscribeTarget | null {
    const parts = token.split('.');
    if (parts.length !== 5 || parts[0] !== 'u1') return null;
    const [, tenantId, customerId, channel, signature] = parts as [
      string,
      string,
      string,
      string,
      string,
    ];
    if (!UUID.test(tenantId) || !UUID.test(customerId)) return null;
    if (!(MESSAGE_CHANNELS as readonly string[]).includes(channel)) return null;
    const expected = Buffer.from(this.sign(parts.slice(0, 4).join('.')));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { tenantId, customerId, channel: channel as MessageChannel };
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url').slice(0, 32);
  }
}
