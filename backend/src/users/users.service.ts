import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ReferenceDataService } from '../itineraries/reference-data.service';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { User, UserStatus } from './schemas/user.schema';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly referenceData: ReferenceDataService,
    private readonly activity: AccountActivityService,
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
      await this.referenceData.assertSupportedCurrency(
        updateProfileDto.preferredCurrency,
      );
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
    if (Object.keys(updates).length > 0) {
      await this.activity.record(
        user._id,
        AccountActivityAction.PROFILE_UPDATED,
      );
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
}
