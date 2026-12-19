import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service.js';
import { MAIL_TRANSPORT, type MailMessage, type MailTransport } from './mail-transport.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Template {
  subject: string;
  /** Paragraphs of plain text (escaped for HTML). */
  paragraphs: string[];
  action?: { label: string; url: string };
  footer?: string;
}

/**
 * Transactional email (English for now; per-locale templates arrive with the
 * notifications module in Phase 8). Sending never throws: a mail outage must
 * not fail sign-up or an invitation, which can be resent.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
    private readonly config: AppConfigService,
  ) {}

  /** Absolute link into the web app. */
  link(path: string, params: Record<string, string> = {}): string {
    const url = new URL(path, this.config.get('WEB_APP_URL'));
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url.toString();
  }

  sendSignUp(to: string, token: string): Promise<void> {
    return this.deliver(to, {
      subject: 'Finish creating your account',
      paragraphs: [
        'Use the button below to set your name and password. The link works once and expires in 24 hours.',
        'If you did not ask for an account, you can ignore this email.',
      ],
      action: { label: 'Create my account', url: this.link('/sign-up/complete', { token }) },
    });
  }

  /** Sent instead of a sign-up link when the email already has an account. */
  sendAccountExists(to: string): Promise<void> {
    return this.deliver(to, {
      subject: 'You already have an account',
      paragraphs: [
        'Someone asked to create an account with this email address, but one already exists.',
        'Sign in with your password, or reset it if you have forgotten it. If this was not you, no action is needed.',
      ],
      action: { label: 'Sign in', url: this.link('/login') },
      footer: `Forgot your password? ${this.link('/forgot-password')}`,
    });
  }

  sendInvitation(
    to: string,
    token: string,
    details: { tenantName: string; inviterName: string },
  ): Promise<void> {
    return this.deliver(to, {
      subject: `${details.inviterName} invited you to ${details.tenantName}`,
      paragraphs: [
        `${details.inviterName} invited you to join ${details.tenantName}.`,
        'The invitation link works once and expires in 72 hours.',
      ],
      action: { label: 'Accept invitation', url: this.link('/accept-invite', { token }) },
    });
  }

  sendPasswordReset(to: string, token: string): Promise<void> {
    return this.deliver(to, {
      subject: 'Reset your password',
      paragraphs: [
        'Use the button below to choose a new password. The link works once and expires in 30 minutes.',
        'Resetting your password signs you out on every device. If you did not ask for this, ignore this email.',
      ],
      action: { label: 'Reset password', url: this.link('/reset-password', { token }) },
    });
  }

  sendEmailVerification(to: string, token: string): Promise<void> {
    return this.deliver(to, {
      subject: 'Confirm your email address',
      paragraphs: ['Confirm that this is your email address. The link expires in 24 hours.'],
      action: { label: 'Confirm email', url: this.link('/verify-email', { token }) },
    });
  }

  private async deliver(to: string, template: Template): Promise<void> {
    try {
      await this.transport.send(this.render(to, template));
    } catch (error) {
      // No address or token in the log: identify by subject only.
      this.logger.error(
        `Email "${template.subject}" could not be sent: ${(error as Error).message}`,
      );
    }
  }

  private render(to: string, t: Template): MailMessage {
    const text = [
      ...t.paragraphs,
      ...(t.action ? [`${t.action.label}: ${t.action.url}`] : []),
      ...(t.footer ? [t.footer] : []),
    ].join('\n\n');
    const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1f1a1c">
${t.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
${
  t.action
    ? `<p><a href="${escapeHtml(t.action.url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#7c3a5b;color:#fff;text-decoration:none">${escapeHtml(t.action.label)}</a></p>
<p style="font-size:12px;color:#6b6266">Or paste this link into your browser: ${escapeHtml(t.action.url)}</p>`
    : ''
}
${t.footer ? `<p style="font-size:12px;color:#6b6266">${escapeHtml(t.footer)}</p>` : ''}
</body></html>`;
    return { to, subject: t.subject, text, html };
  }
}
