import { Injectable, ConflictException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';

import { RegisterDto } from './dto/register.dto';

import { JwtService } from '@nestjs/jwt';

import { UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly jwtService: JwtService,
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
  async login(loginDto: LoginDto) {
    const email = loginDto.email.trim().toLowerCase();

    const user = await this.userModel
      .findOne({ email })
      .select('+passwordHash')
      .exec();

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const now = new Date();

    // Reject accounts temporarily locked after failed login attempts.
    if (user.lockUntil && user.lockUntil > now) {
      throw new UnauthorizedException(
        'Account temporarily locked. Please try again later.',
      );
    }

    // Reject suspended or deactivated accounts.
    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(
        user.status === UserStatus.SUSPENDED
          ? 'Account suspended'
          : 'Account is not active',
      );
    }

    const passwordMatches = await bcrypt.compare(
      loginDto.password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      const attemptTime = new Date();

      const updatedUser = await this.userModel.findOneAndUpdate(
        {
          _id: user._id,
          status: UserStatus.ACTIVE,
          $or: [{ lockUntil: null }, { lockUntil: { $lte: attemptTime } }],
        },
        [
          {
            $set: {
              failedLoginAttempts: {
                $add: [
                  {
                    $cond: [
                      {
                        $and: [
                          { $ne: ['$lockUntil', null] },
                          { $lte: ['$lockUntil', attemptTime] },
                        ],
                      },
                      0,
                      { $ifNull: ['$failedLoginAttempts', 0] },
                    ],
                  },
                  1,
                ],
              },
            },
          },
          {
            $set: {
              lockUntil: {
                $cond: [
                  { $gte: ['$failedLoginAttempts', 5] },
                  new Date(attemptTime.getTime() + 15 * 60 * 1000),
                  null,
                ],
              },
            },
          },
        ],

        { new: true, updatePipeline: true },
      );

      if (!updatedUser) {
        throw new UnauthorizedException(
          'Account temporarily locked or unavailable.',
        );
      }

      throw new UnauthorizedException('Invalid email or password');
    }

    // Reset failed attempts only if the account is still eligible for login.
    const resetResult = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }],
      },
      {
        $set: {
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
    );

    if (resetResult.matchedCount === 0) {
      throw new UnauthorizedException(
        'Account temporarily locked or unavailable.',
      );
    }


    const accessToken = await this.jwtService.signAsync({
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
    });

    return {
      message: 'Login successful',
      accessToken,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    };
  }
}
