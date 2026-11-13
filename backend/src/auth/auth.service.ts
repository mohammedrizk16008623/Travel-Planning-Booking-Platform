import { randomUUID } from 'node:crypto';
import {
  Injectable,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';

import { RegisterDto } from './dto/register.dto';

import { JwtService } from '@nestjs/jwt';

import { UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';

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
        (error as { code: unknown }).code === 11000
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

    const sessionId = randomUUID();

    const accessToken = await this.jwtService.signAsync({
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      type: 'access',
      sid: sessionId,
    });

    const refreshToken = await this.jwtService.signAsync(
      {
        sub: user._id.toString(),
        type: 'refresh',
        sid: sessionId,
      },
      {
        expiresIn: '7d',
      },
    );

    const refreshTokenHash = await bcrypt.hash(refreshToken, 12);

    const sessionResult = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
      },
      {
        $set: {
          refreshTokenHash,
          lastSessionActivity: new Date(),
          activeSessionId: sessionId,
        },
      },
    );

    if (sessionResult.matchedCount === 0) {
      throw new UnauthorizedException('Account is no longer active');
    }

    return {
      message: 'Login successful',
      accessToken,
      refreshToken,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  async verifyAccessToken(
    token: string,
  ): Promise<{ userId: string; sessionId: string }> {
    try {
      const payload = await this.jwtService.verifyAsync<{
        sub: string;
        type?: string;
        sid?: string;
      }>(token);

      if (
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        payload.type !== 'access' ||
        typeof payload.sid !== 'string' ||
        !payload.sid
      ) {
        throw new UnauthorizedException('Invalid access token');
      }

      const user = await this.userModel
        .findById(payload.sub)
        .select('+refreshTokenHash +activeSessionId')
        .exec();

      if (
        !user ||
        user.status !== UserStatus.ACTIVE ||
        !user.refreshTokenHash ||
        !user.activeSessionId ||
        user.activeSessionId !== payload.sid ||
        !user.lastSessionActivity
      ) {
        throw new UnauthorizedException('Session expired or invalid');
      }

      const inactivityLimit = 30 * 60 * 1000;

      if (
        Date.now() - new Date(user.lastSessionActivity).getTime() >=
        inactivityLimit
      ) {
        throw new UnauthorizedException('Session expired or invalid');
      }

      return {
        userId: payload.sub,
        sessionId: payload.sid,
      };
    } catch {
      throw new UnauthorizedException('Session expired or invalid');
    }
  }

  async verifyRefreshToken(
    token: string,
  ): Promise<{ userId: string; sessionId: string }> {
    try {
      const payload = await this.jwtService.verifyAsync<{
        sub: string;
        type?: string;
        sid?: string;
      }>(token);

      if (
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        payload.type !== 'refresh' ||
        typeof payload.sid !== 'string' ||
        !payload.sid
      ) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      const user = await this.userModel
        .findById(payload.sub)
        .select('+refreshTokenHash +activeSessionId')
        .exec();

      if (
        !user ||
        user.status !== UserStatus.ACTIVE ||
        !user.refreshTokenHash ||
        user.activeSessionId !== payload.sid ||
        !user.lastSessionActivity
      ) {
        throw new UnauthorizedException('Session expired or invalid');
      }

      const inactivityLimit = 30 * 60 * 1000;

      if (
        Date.now() - new Date(user.lastSessionActivity).getTime() >=
        inactivityLimit
      ) {
        throw new UnauthorizedException('Session expired or invalid');
      }

      const tokenMatches = await bcrypt.compare(token, user.refreshTokenHash);

      if (!tokenMatches) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      return {
        userId: payload.sub,
        sessionId: payload.sid,
      };
    } catch {
      throw new UnauthorizedException('Session expired or invalid');
    }
  }

  async getAuthenticatedUser(userId: string) {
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
    };
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.userModel.updateOne(
      {
        _id: userId,
        activeSessionId: sessionId,
      },
      {
        $set: {
          refreshTokenHash: null,
          lastSessionActivity: null,
          activeSessionId: null,
        },
      },
    );
  }

  async changePassword(
    userId: string,
    changePasswordDto: ChangePasswordDto,
  ): Promise<{ message: string }> {
    const user = await this.userModel
      .findById(userId)
      .select('+passwordHash')
      .exec();

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException(
        'Account is not active or does not exist',
      );
    }

    const currentPasswordMatches = await bcrypt.compare(
      changePasswordDto.currentPassword,
      user.passwordHash,
    );

    if (!currentPasswordMatches) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const newPasswordMatches = await bcrypt.compare(
      changePasswordDto.newPassword,
      user.passwordHash,
    );

    if (newPasswordMatches) {
      throw new BadRequestException(
        'New password must be different from the current password',
      );
    }

    const passwordHash = await bcrypt.hash(changePasswordDto.newPassword, 12);

    const result = await this.userModel.updateOne(
      {
        _id: userId,
        status: UserStatus.ACTIVE,
        passwordHash: user.passwordHash,
      },
      {
        $set: {
          passwordHash,
          mustChangePassword: false,
          refreshTokenHash: null,
          activeSessionId: null,
          lastSessionActivity: null,
        },
      },
    );

    if (result.matchedCount === 0) {
      throw new UnauthorizedException(
        'Password change failed. Please sign in again.',
      );
    }

    return {
      message: 'Password changed successfully. Please log in again.',
    };
  }
}
