import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { User, UserStatus } from './schemas/user.schema';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
  ) {}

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
}
