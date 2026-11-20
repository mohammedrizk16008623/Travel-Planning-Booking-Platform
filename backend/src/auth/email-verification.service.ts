import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createTransport, type Transporter } from 'nodemailer';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESEND_INTERVAL_MS = 60 * 1000;

function hashCode(code: string) {
  return createHash('sha256').update(code).digest('hex');
}

@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);
  private readonly mail?: { transport: Transporter; from: string };

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    config: ConfigService,
    private readonly activity: AccountActivityService,
  ) {
    const smtpUrl = config.get<string>('SMTP_URL')?.trim();
    const from = config.get<string>('SMTP_FROM')?.trim();
    if (!smtpUrl && !from) return;

    if (!smtpUrl || !from || !URL.canParse(smtpUrl)) {
      throw new Error(
        'Configure SMTP_URL and SMTP_FROM to enable email verification',
      );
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

    this.mail = {
      from,
      transport: createTransport({
        host: url.hostname,
        port: url.port ? Number(url.port) : undefined,
        auth,
        secure,
        requireTLS: !secure,
        tls: { rejectUnauthorized: true },
        connectionTimeout: 5_000,
        greetingTimeout: 5_000,
        socketTimeout: 10_000,
        disableFileAccess: true,
        disableUrlAccess: true,
      }),
    };
  }

  createChallenge() {
    if (!this.mail) return;

    const code = randomBytes(32).toString('hex');
    const now = Date.now();
    return {
      code,
      fields: {
        emailVerificationPending: true,
        emailVerificationTokenHash: hashCode(code),
        emailVerificationIssuedAt: new Date(now),
        emailVerificationExpiresAt: new Date(now + VERIFICATION_TTL_MS),
      },
    };
  }

  async send(email: string, code: string): Promise<boolean> {
    if (!this.mail) return false;

    try {
      await this.mail.transport.sendMail({
        from: this.mail.from,
        to: email,
        subject: 'Verify your travel account',
        text: `Your email verification code is ${code}. It expires in 24 hours.`,
      });
      return true;
    } catch {
      // SMTP errors can contain the recipient and details of the connection.
      this.logger.warn('Could not send an email verification code');
      return false;
    }
  }

  async verify(code: string) {
    const now = new Date();
    const user = await this.userModel
      .findOneAndUpdate(
        {
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerificationPending: true,
          emailVerificationTokenHash: hashCode(code),
          emailVerificationExpiresAt: { $gt: now },
        },
        {
          $set: { emailVerificationPending: false, emailVerifiedAt: now },
          $unset: {
            emailVerificationTokenHash: 1,
            emailVerificationExpiresAt: 1,
            emailVerificationIssuedAt: 1,
          },
        },
        { projection: { _id: 1 } },
      )
      .lean()
      .exec();

    if (!user) {
      throw new BadRequestException('Verification code is invalid or expired');
    }

    await this.activity.record(user._id, AccountActivityAction.EMAIL_VERIFIED);
    return { message: 'Email verified successfully' };
  }

  async resend(userId: Types.ObjectId, email: string): Promise<void> {
    const challenge = this.createChallenge();
    if (!challenge) {
      throw new ServiceUnavailableException(
        'Email verification is unavailable',
      );
    }

    const cutoff = new Date(
      challenge.fields.emailVerificationIssuedAt.getTime() - RESEND_INTERVAL_MS,
    );
    const previous = await this.userModel
      .findOneAndUpdate(
        {
          _id: userId,
          email,
          status: UserStatus.ACTIVE,
          emailVerificationPending: true,
          emailVerificationIssuedAt: { $lte: cutoff },
        },
        { $set: challenge.fields },
        { returnDocument: 'before' },
      )
      .select('+emailVerificationTokenHash +emailVerificationExpiresAt')
      .exec();

    if (!previous || (await this.send(email, challenge.code))) return;

    // Retain the previous code on delivery failure while keeping the cooldown.
    await this.userModel.updateOne(
      {
        _id: userId,
        emailVerificationPending: true,
        emailVerificationTokenHash: challenge.fields.emailVerificationTokenHash,
      },
      {
        $set: {
          emailVerificationTokenHash: previous.emailVerificationTokenHash,
          emailVerificationExpiresAt: previous.emailVerificationExpiresAt,
        },
      },
    );
    throw new ServiceUnavailableException(
      'Could not send a verification email',
    );
  }
}
