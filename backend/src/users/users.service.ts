import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { User, UserStatus } from './schemas/user.schema';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
  ) {}

  // ACC-11: Retrieve the authenticated user's profile
  async getMyProfile(userId: string) {
    const user = await this.userModel.findById(userId).exec();

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User not found or account is inactive');
    }

    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      phone: user.phone,
      preferredCurrency: user.preferredCurrency,
    };
  }

  // ACC-09: Update the authenticated user's profile
  async updateMyProfile(userId: string, updateProfileDto: UpdateProfileDto) {
    const updates: {
      name?: string;
      phone?: string | null;
      preferredCurrency?: string;
    } = {};

    if (updateProfileDto.name !== undefined) {
      updates.name = updateProfileDto.name.trim();
    }

    if (updateProfileDto.phone !== undefined) {
      updates.phone = updateProfileDto.phone;
    }

    if (updateProfileDto.preferredCurrency !== undefined) {
      updates.preferredCurrency = updateProfileDto.preferredCurrency;
    }

    const user = await this.userModel
      .findOneAndUpdate(
        {
          _id: userId,
          status: UserStatus.ACTIVE,
        },
        { $set: updates },
        {
          new: true,
          runValidators: true,
        },
      )
      .exec();

    if (!user) {
      throw new UnauthorizedException('User not found or account is inactive');
    }

    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      phone: user.phone,
      preferredCurrency: user.preferredCurrency,
    };
  }

  // ACC-12: Soft-delete the authenticated user's account.
  async deleteMyAccount(userId: string) {
    const user = await this.userModel
      .findOneAndUpdate(
        {
          _id: userId,
          status: UserStatus.ACTIVE,
        },
        {
          $set: {
            status: UserStatus.DEACTIVATED,

            // Revoke the active authentication session.
            refreshTokenHash: null,
            activeSessionId: null,
            lastSessionActivity: null,

            // Clear temporary login restrictions.
            failedLoginAttempts: 0,
            lockUntil: null,
          },
        },
        {
          new: true,
          runValidators: true,
        },
      )
      .exec();

    if (!user) {
      throw new UnauthorizedException('User not found or account is inactive');
    }

    return {
      message: 'Account deactivated successfully',
    };
  }
}
