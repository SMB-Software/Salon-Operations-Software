import { createHmac, timingSafeEqual } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { MessageChannel } from '@salon/shared';
import type { MailTransport } from '../../mail/mail-transport.js';

/** What a provider is asked to send. */
export interface OutgoingMessage {
  /** Our notification id: the provider's client reference where it has one. */
  id: string;
  channel: MessageChannel;
  /** E.164 phone number, or an email address. */
  to: string;
  subject: string | null;
  body: string;
  /** Email: the HTML version of `body`. */
  html?: string;
  locale: string;
  /**
   * WhatsApp: business-initiated messages must use a template approved by
   * Meta; its parameters are the event's variables, in order.
   */
  whatsappTemplate?: { name: string; language: string; parameters: string[] };
}

export interface SendResult {
  /** The provider's id for the message (null when it gives none). */
  providerMessageId: string | null;
}

/**
 * A provider refused or failed. `retryable` errors (outage, rate limit,
 * timeout) are tried again with backoff; others (bad number, rejected
 * template, bad credentials) fail the message at once.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

/**
 * Port for one channel's provider (docs/14-localization.md: SMS gateways and
 * the WhatsApp Business Platform sit behind it). Chosen by SMS_DRIVER,
 * WHATSAPP_DRIVER and MAIL_TRANSPORT; business code never knows which.
 */
export interface MessagingProvider {
  /** Stored with each message, e.g. "notifylk", "whatsapp-cloud". */
  readonly name: string;
  readonly channel: MessageChannel;
  send(message: OutgoingMessage): Promise<SendResult>;
}

export const MESSAGING_PROVIDERS = Symbol('MESSAGING_PROVIDERS');
export type MessagingProviders = ReadonlyMap<MessageChannel, MessagingProvider>;

/** Last digits only: phone numbers and addresses are personal data (no PII in logs). */
export const maskAddress = (to: string): string =>
  to.includes('@') ? `***@${to.split('@')[1]}` : `***${to.slice(-3)}`;

/** E.164 without the plus, as SMS gateways and WhatsApp expect. */
const digits = (e164: string): string => e164.replace(/^\+/, '');

/** Network failures and timeouts are worth retrying. */
async function post(
  url: string,
  init: RequestInit,
  timeoutMs = 10_000,
): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new ProviderError(`Provider unreachable: ${(error as Error).message}`, true, 'NETWORK');
  }
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: keep the text.
  }
  return { status: response.status, body };
}

const retryableStatus = (status: number) => status === 429 || status >= 500;

// -----------------------------------------------------------------------------
// Development and tests
// -----------------------------------------------------------------------------

/** Development only: logs each message (the env schema refuses it in production). */
export class ConsoleMessagingProvider implements MessagingProvider {
  readonly name: string;
  private readonly logger: Logger;
  private sequence = 0;

  constructor(readonly channel: MessageChannel) {
    this.name = `console-${channel.toLowerCase()}`;
    this.logger = new Logger(`Messages:${channel}`);
  }

  send(message: OutgoingMessage): Promise<SendResult> {
    this.logger.log(
      `To: ${message.to}${message.subject ? `\nSubject: ${message.subject}` : ''}\n\n${message.body}`,
    );
    return Promise.resolve({ providerMessageId: `${this.name}-${++this.sequence}` });
  }
}

/**
 * Tests: keeps what was sent, and can play an outage (`outage = true`) or
 * fail the next calls, so suites can prove retries and consent rules.
 */
export class MemoryMessagingProvider implements MessagingProvider {
  readonly name: string;
  readonly sent: OutgoingMessage[] = [];
  /** Every call fails with a retryable error while true. */
  outage = false;
  private failures: { retryable: boolean; code: string }[] = [];
  private sequence = 0;

  constructor(readonly channel: MessageChannel) {
    this.name = `memory-${channel.toLowerCase()}`;
  }

  /** The next `count` calls fail (retryable or not). */
  failNext(count: number, retryable = true, code = 'TEST_FAILURE'): void {
    for (let i = 0; i < count; i++) this.failures.push({ retryable, code });
  }

  send(message: OutgoingMessage): Promise<SendResult> {
    if (this.outage) {
      return Promise.reject(new ProviderError('Provider outage (test)', true, 'OUTAGE'));
    }
    const failure = this.failures.shift();
    if (failure) {
      return Promise.reject(
        new ProviderError(
          `Provider refused (test): ${failure.code}`,
          failure.retryable,
          failure.code,
        ),
      );
    }
    this.sent.push(message);
    return Promise.resolve({ providerMessageId: `${this.name}-${++this.sequence}` });
  }

  to(address: string): OutgoingMessage[] {
    return this.sent.filter((m) => m.to === address);
  }

  clear(): void {
    this.sent.length = 0;
    this.failures = [];
    this.outage = false;
  }
}

// -----------------------------------------------------------------------------
// Email (through the platform's mail transport)
// -----------------------------------------------------------------------------

export class EmailMessagingProvider implements MessagingProvider {
  readonly name = 'email';
  readonly channel = 'EMAIL' as const;

  constructor(private readonly transport: MailTransport) {}

  async send(message: OutgoingMessage): Promise<SendResult> {
    try {
      await this.transport.send({
        to: message.to,
        subject: message.subject ?? '',
        text: message.body,
        html: message.html ?? message.body,
      });
    } catch (error) {
      // SMTP errors don't say reliably whether a retry helps; the mailbox
      // rejecting an address (5xx) does not.
      const code = (error as { responseCode?: number }).responseCode;
      throw new ProviderError(
        `Email not accepted: ${(error as Error).message}`,
        !(code && code >= 500 && code < 600),
        code ? String(code) : 'SMTP',
      );
    }
    return { providerMessageId: null };
  }
}

// -----------------------------------------------------------------------------
// SMS: Notify.lk (Sri Lankan gateway, HTTP API)
// -----------------------------------------------------------------------------

export interface NotifyLkConfig {
  userId: string;
  apiKey: string;
  senderId: string;
  baseUrl?: string;
}

/**
 * Notify.lk: `POST /api/v1/send` with the account, the approved sender id
 * (mask), the number without "+" and the text; Sinhala and Tamil need
 * `type=unicode`. It returns no message id.
 */
export class NotifyLkSmsProvider implements MessagingProvider {
  readonly name = 'notifylk';
  readonly channel = 'SMS' as const;

  constructor(private readonly config: NotifyLkConfig) {}

  /** The request (exposed for tests). */
  request(message: OutgoingMessage): { url: string; body: URLSearchParams } {
    const body = new URLSearchParams({
      user_id: this.config.userId,
      api_key: this.config.apiKey,
      sender_id: this.config.senderId,
      to: digits(message.to),
      message: message.body,
    });
    // eslint-disable-next-line no-control-regex
    if (/[^\x00-\x7F]/.test(message.body)) body.set('type', 'unicode');
    return { url: `${this.config.baseUrl ?? 'https://app.notify.lk'}/api/v1/send`, body };
  }

  async send(message: OutgoingMessage): Promise<SendResult> {
    const { url, body } = this.request(message);
    const result = await post(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const payload = result.body as { status?: string; message?: string } | null;
    if (result.status >= 200 && result.status < 300 && payload?.status === 'success') {
      return { providerMessageId: null };
    }
    throw new ProviderError(
      `Notify.lk refused the SMS: ${payload?.message ?? `HTTP ${result.status}`}`,
      retryableStatus(result.status),
      String(result.status),
    );
  }
}

// -----------------------------------------------------------------------------
// WhatsApp Business Platform (Cloud API)
// -----------------------------------------------------------------------------

export interface WhatsAppCloudConfig {
  phoneNumberId: string;
  accessToken: string;
  apiVersion: string;
  baseUrl?: string;
}

/** Cloud API error codes worth retrying: rate limits and temporary failures. */
const WHATSAPP_RETRYABLE = new Set([
  1, 2, 4, 80007, 130429, 131000, 131016, 131048, 131056, 133004,
]);

/** WhatsApp language codes of our locales (the template must be approved in each). */
export const WHATSAPP_LANGUAGE: Record<string, string> = {
  'en-LK': 'en',
  'si-LK': 'si',
  'ta-LK': 'ta',
};

export class WhatsAppCloudProvider implements MessagingProvider {
  readonly name = 'whatsapp-cloud';
  readonly channel = 'WHATSAPP' as const;

  constructor(private readonly config: WhatsAppCloudConfig) {}

  /** The request body (exposed for tests). */
  payload(message: OutgoingMessage): Record<string, unknown> {
    const template = message.whatsappTemplate;
    if (!template) {
      throw new ProviderError(
        'WhatsApp needs an approved template for this message',
        false,
        'NO_TEMPLATE',
      );
    }
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: digits(message.to),
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language },
        components: [
          {
            type: 'body',
            parameters: template.parameters.map((text) => ({ type: 'text', text: text || '-' })),
          },
        ],
      },
      // Returned in status webhooks: lets us match receipts without a lookup.
      biz_opaque_callback_data: message.id,
    };
  }

  async send(message: OutgoingMessage): Promise<SendResult> {
    const base = this.config.baseUrl ?? 'https://graph.facebook.com';
    const result = await post(
      `${base}/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(this.payload(message)),
      },
    );
    const body = result.body as {
      messages?: { id: string }[];
      error?: { code?: number; message?: string };
    } | null;
    const id = body?.messages?.[0]?.id;
    if (result.status >= 200 && result.status < 300 && id) return { providerMessageId: id };
    const code = body?.error?.code;
    throw new ProviderError(
      `WhatsApp refused the message: ${body?.error?.message ?? `HTTP ${result.status}`}`,
      retryableStatus(result.status) || (code !== undefined && WHATSAPP_RETRYABLE.has(code)),
      code !== undefined ? String(code) : String(result.status),
    );
  }
}

/** Meta signs webhook calls: `X-Hub-Signature-256: sha256=<HMAC of the raw body>`. */
export function verifyMetaSignature(
  rawBody: Buffer | undefined,
  header: string | undefined,
  appSecret: string,
): boolean {
  if (!rawBody || !header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const given = Buffer.from(header.slice('sha256='.length), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Constant-time comparison of a shared webhook secret. */
export function secretMatches(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
