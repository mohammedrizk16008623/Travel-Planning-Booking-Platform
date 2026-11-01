import { Injectable, ConflictException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';

import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
  ) {}

  async register(registerDto: RegisterDto) {
    const normalizedEmail = registerDto.email.trim().toLowerCase();

    // Check whether this email is already registered.
    const existingUser = await this.userModel
      .findOne({ email: normalizedEmail })
      .exec();

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    // Hash the password before saving it.
    const passwordHash = await bcrypt.hash(registerDto.password, 12);

    try {
      const user = await this.userModel.create({
        name: registerDto.name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        termsAccepted: registerDto.termsAccepted,
        privacyAccepted: registerDto.privacyAccepted,
      });

      // Never return the password or password hash.
      return {
        message: 'Registration successful',
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          status: user.status,
        },
      };
    } catch (error) {
      // Handle duplicate emails even if two requests arrive together.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 11000
      ) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }
  }
}
