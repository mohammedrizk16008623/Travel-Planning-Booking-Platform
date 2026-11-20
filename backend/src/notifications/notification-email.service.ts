import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createTransport, type Transporter } from 'nodemailer';
import { User } from '../users/schemas/user.schema';
import type { NotificationInput } from './notifications.service';

const EMAIL_EVENTS = new Set([
  'account_suspended',
  'account_reactivated',
  'provider_deactivated',
  'provider_reactivated',
  'flight_booking_confirmed',
  'hotel_booking_confirmed',
  'flight_booking_cancelled',
  'hotel_booking_cancelled',
  'flight_cancelled',
  'flight_schedule_changed',
  'booking_refund',
  'payment_refund_updated',
]);

/** GEN-01-B SMTP delivery, after the underlying action has committed. */
@Injectable()
export class NotificationEmailService {
  private readonly logger = new Logger(NotificationEmailService.name);
  private readonly transport?: Transporter;
  private readonly sender?: string;
  private readonly testInbox?: string;

  constructor(
    config: ConfigService,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {
    const url = config.get<string>('GEN_SMTP_URL')?.trim();
    if (!url) return;

    if (!URL.canParse(url))
      throw new Error('GEN_SMTP_URL must be a valid SMTP URL');
    const endpoint = new URL(url);
    if (
      !endpoint.hostname ||
      !['smtp:', 'smtps:'].includes(endpoint.protocol)
    ) {
      throw new Error('GEN_SMTP_URL must use smtp:// or smtps://');
    }
    this.sender = config.get<string>('GEN_SMTP_FROM')?.trim();
    this.testInbox = config.get<string>('SMTP_TEST_INBOX')?.trim() || undefined;
    if (!this.sender)
      throw new Error('GEN_SMTP_FROM is required when GEN_SMTP_URL is set');
    if (config.get('NODE_ENV') !== 'production' && !this.testInbox) {
      throw new Error('SMTP_TEST_INBOX is required for development SMTP');
    }

    this.transport = createTransport({
      host: endpoint.hostname.replace(/^\[|\]$/g, ''),
      port: endpoint.port
        ? Number(endpoint.port)
        : endpoint.protocol === 'smtps:'
          ? 465
          : 587,
      secure: endpoint.protocol === 'smtps:',
      auth: endpoint.username
        ? {
            user: decodeURIComponent(endpoint.username),
            pass: decodeURIComponent(endpoint.password),
          }
        : undefined,
      requireTLS:
        endpoint.protocol === 'smtp:' &&
        !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname),
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 5000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async sendNotification(
    userId: string,
    notification: Pick<NotificationInput, 'type' | 'title' | 'message'>,
  ) {
    if (!this.transport || !EMAIL_EVENTS.has(notification.type)) return;
    try {
      const recipient =
        this.testInbox ??
        (
          await this.users
            .findById(new Types.ObjectId(userId))
            .select('email')
            .lean()
            .exec()
        )?.email;
      if (recipient) {
        await this.deliver(recipient, notification.title, notification.message);
      }
    } catch {
      this.logger.warn(`Could not email notification ${notification.type}`);
    }
  }

  async sendModeratorInvitation(email: string, name: string) {
    if (!this.transport) return;
    try {
      await this.deliver(
        this.testInbox ?? email,
        'Your Travel Planning moderator account',
        `Hello ${name}, your moderator account is ready. Contact your administrator for your temporary password and change it when you first sign in.`,
      );
    } catch {
      this.logger.warn('Could not email moderator invitation');
    }
  }

  private async deliver(to: string, subject: string, text: string) {
    await this.transport?.sendMail({ from: this.sender, to, subject, text });
  }
}
