import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { User, UserStatus } from '../users/schemas/user.schema';
import { MailService } from './mail.service';

/** ACC-07: how long an emailed reset code stays valid. */
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
/** ACC-07: at most one reset email per account per minute. */
export const PASSWORD_RESET_INTERVAL_MS = 60 * 1000;

const FORGOT_PASSWORD_MESSAGE =
  'If an active account uses this email, a password reset code has been sent.';
const INVALID_CODE = 'Reset code is invalid or expired';

function hashCode(code: string) {
  return createHash('sha256').update(code).digest('hex');
}

/**
 * ACC-07 (optional): forgotten-password recovery by email. The answer to a
 * request never says whether the email belongs to an account. The code is
 * random, stored only as a hash, valid for one hour and usable once. A reset
 * ends every session and clears a login lockout.
 */
@Injectable()
export class PasswordRecoveryService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly mail: MailService,
    private readonly activity: AccountActivityService,
  ) {}

  async requestReset(email: string): Promise<{ message: string }> {
    if (!this.mail.enabled) {
      throw new ServiceUnavailableException(
        'Password recovery by email is unavailable',
      );
    }

    const code = randomBytes(32).toString('hex');
    const now = Date.now();
    const cutoff = new Date(now - PASSWORD_RESET_INTERVAL_MS);

    const user = await this.userModel
      .findOneAndUpdate(
        {
          email: email.trim().toLowerCase(),
          status: UserStatus.ACTIVE,
          $or: [
            { passwordResetIssuedAt: { $exists: false } },
            { passwordResetIssuedAt: null },
            { passwordResetIssuedAt: { $lte: cutoff } },
          ],
        },
        {
          $set: {
            passwordResetTokenHash: hashCode(code),
            passwordResetIssuedAt: new Date(now),
            passwordResetExpiresAt: new Date(now + PASSWORD_RESET_TTL_MS),
          },
        },
        { projection: { email: 1 } },
      )
      .lean()
      .exec();

    if (user) {
      // Not awaited, so the answer takes as long whether or not the account
      // exists. MailService.send never throws.
      void this.mail.send(
        user.email,
        'Reset your travel account password',
        `Your password reset code is ${code}. It expires in 1 hour. ` +
          'If you did not ask to reset your password, ignore this email.',
      );
    }

    return { message: FORGOT_PASSWORD_MESSAGE };
  }

  async resetPassword(
    code: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const tokenHash = hashCode(code);
    const user = await this.userModel
      .findOne({
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { $gt: new Date() },
        status: UserStatus.ACTIVE,
      })
      .select('+passwordHash')
      .exec();

    if (!user) throw new BadRequestException(INVALID_CODE);

    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw new BadRequestException(
        'New password must be different from the current password',
      );
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    // Single use: only the request that still finds the code wins.
    const result = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        passwordResetTokenHash: tokenHash,
      },
      {
        $set: {
          passwordHash,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockUntil: null,
          refreshTokenHash: null,
          activeSessionId: null,
          lastSessionActivity: null,
        },
        $unset: {
          passwordResetTokenHash: 1,
          passwordResetIssuedAt: 1,
          passwordResetExpiresAt: 1,
        },
      },
    );

    if (result.modifiedCount === 0) throw new BadRequestException(INVALID_CODE);

    await this.activity.record(user._id, AccountActivityAction.PASSWORD_RESET);

    return { message: 'Password reset successfully. Please log in.' };
  }
}
