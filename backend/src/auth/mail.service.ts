import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

/**
 * Outgoing email for ACC-02 (verification) and ACC-07 (password recovery).
 * Disabled when neither SMTP_URL nor SMTP_FROM is set; half a configuration
 * fails at startup instead of silently dropping emails.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly mail?: {
    transport: Transporter;
    from: string;
    /** Outside production every email goes here instead, if it is set */
    testInbox?: string;
  };

  constructor(config: ConfigService) {
    const smtpUrl = config.get<string>('SMTP_URL')?.trim();
    const from = config.get<string>('SMTP_FROM')?.trim();
    if (!smtpUrl && !from) return;

    if (!smtpUrl || !from || !URL.canParse(smtpUrl)) {
      throw new Error('Configure SMTP_URL and SMTP_FROM to enable email');
    }

    const url = new URL(smtpUrl);
    if (!url.hostname || !['smtp:', 'smtps:'].includes(url.protocol)) {
      throw new Error('SMTP_URL must use smtp:// or smtps://');
    }
    const secure = url.protocol === 'smtps:';
    const auth = url.username
      ? {
          user: decodeURIComponent(url.username),
          pass: decodeURIComponent(url.password),
        }
      : undefined;

    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

    this.mail = {
      from,
      testInbox:
        config.get('NODE_ENV') === 'production'
          ? undefined
          : config.get<string>('SMTP_TEST_INBOX')?.trim() || undefined,
      transport: createTransport({
        host: url.hostname,
        port: url.port ? Number(url.port) : undefined,
        auth,
        secure,
        // A local test inbox (Mailpit) speaks plain SMTP
        requireTLS: !secure && !local,
        tls: { rejectUnauthorized: true },
        connectionTimeout: 5_000,
        greetingTimeout: 5_000,
        socketTimeout: 10_000,
        disableFileAccess: true,
        disableUrlAccess: true,
      }),
    };
  }

  get enabled(): boolean {
    return this.mail !== undefined;
  }

  /** Sends a plain-text email. Returns false when it could not be sent. */
  async send(to: string, subject: string, text: string): Promise<boolean> {
    if (!this.mail) return false;

    const { testInbox } = this.mail;
    try {
      await this.mail.transport.sendMail({
        from: this.mail.from,
        to: testInbox ?? to,
        subject,
        text: testInbox ? `[Test copy of an email to ${to}]\n\n${text}` : text,
      });
      return true;
    } catch {
      // SMTP errors can contain the recipient and details of the connection.
      this.logger.warn(`Could not send an email: ${subject}`);
      return false;
    }
  }
}
