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
}
