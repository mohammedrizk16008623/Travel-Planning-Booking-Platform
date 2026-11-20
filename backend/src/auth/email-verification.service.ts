import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { MailService } from './mail.service';

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESEND_INTERVAL_MS = 60 * 1000;

function hashCode(code: string) {
  return createHash('sha256').update(code).digest('hex');
}

@Injectable()
export class EmailVerificationService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly mail: MailService,
    private readonly activity: AccountActivityService,
  ) {}

  createChallenge() {
    if (!this.mail.enabled) return;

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

  send(email: string, code: string): Promise<boolean> {
    return this.mail.send(
      email,
      'Verify your travel account',
      `Your email verification code is ${code}. It expires in 24 hours.`,
    );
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
