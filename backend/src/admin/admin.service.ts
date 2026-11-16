import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { isValidObjectId, Model } from 'mongoose';
import { AuthService } from '../auth/auth.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly authService: AuthService,
  ) {}

  private generateTemporaryPassword(): string {
    let password: string;
    do {
      password = randomBytes(18).toString('base64url');
    } while (!/[A-Za-z]/.test(password) || !/\d/.test(password));
    return password;
  }

  async suspendAccount(userId: string, accessToken: string) {
    // 1. Require authentication.
    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    // 2. Verify the session and administrator permissions.
    const session = await this.authService.verifyAccessToken(accessToken);

    const admin = await this.userModel.findById(session.userId).exec();

    if (!admin || admin.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Administrator account unavailable');
    }

    if (admin.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Administrator access required');
    }

    // 3. Validate the target account ID.
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user ID');
    }

    // 4. Prevent administrators from suspending themselves.
    if (userId === admin._id.toString()) {
      throw new ForbiddenException('Cannot suspend your own account');
    }

    // 5. Suspend only an active, non-admin account.
    // Use an atomic update to avoid concurrent status changes.
    const target = await this.userModel
      .findOneAndUpdate(
        {
          _id: userId,
          role: { $ne: UserRole.ADMIN },
          status: UserStatus.ACTIVE,
        },
        {
          $set: {
            status: UserStatus.SUSPENDED,

            // Immediately invalidate the existing session.
            refreshTokenHash: null,
            activeSessionId: null,
            lastSessionActivity: null,
          },
        },
        { new: true },
      )
      .exec();

    if (!target) {
      const existingAccount = await this.userModel.findById(userId).exec();

      if (!existingAccount) {
        throw new NotFoundException('Account not found');
      }

      if (existingAccount.role === UserRole.ADMIN) {
        throw new ForbiddenException('Cannot suspend administrator accounts');
      }

      if (existingAccount.status === UserStatus.SUSPENDED) {
        throw new BadRequestException('Account is already suspended');
      }

      throw new BadRequestException('Only active accounts can be suspended');
    }

    // 6. Return only safe account information.
    return {
      message: 'Account suspended successfully',
      account: {
        id: target._id.toString(),
        name: target.name,
        email: target.email,
        role: target.role,
        status: target.status,
      },
    };
  }

  async resetUserPassword(userId: string, accessToken: string) {
    if (!accessToken)
      throw new UnauthorizedException('Authentication required');
    const session = await this.authService.verifyAccessToken(accessToken);
    const admin = await this.userModel.findById(session.userId).exec();
    if (!admin || admin.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Administrator account unavailable');
    }
    if (admin.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Administrator access required');
    }
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user ID');
    }
    // Admin accounts are excluded: ACC-07a covers users and moderators.
    const target = await this.userModel
      .findOne({
        _id: userId,
        role: {
          $in: [
            UserRole.USER,
            UserRole.HOTEL_MODERATOR,
            UserRole.AIRLINE_MODERATOR,
          ],
        },
      })
      .exec();
    if (!target) throw new NotFoundException('User or moderator not found');

    const temporaryPassword = this.generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const result = await this.userModel.updateOne(
      { _id: target._id, role: target.role },
      {
        $set: {
          passwordHash,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          lockUntil: null,
          refreshTokenHash: null,
          activeSessionId: null,
          lastSessionActivity: null,
        },
      },
    );
    if (result.matchedCount !== 1) {
      throw new NotFoundException('User or moderator not found');
    }
    // Display once to the authorized admin; never log or store plaintext.
    return {
      message:
        'Temporary password generated. User must change it at next login.',
      userId: target._id.toString(),
      temporaryPassword,
      mustChangePassword: true,
    };
  }
}
