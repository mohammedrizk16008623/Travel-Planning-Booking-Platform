import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { isValidObjectId, Model, QueryFilter } from 'mongoose';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../notifications/notifications.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AuditLogsService } from './audit-logs.service';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly authService: AuthService,
    @Optional()
    private readonly auditLogsService?: AuditLogsService,
    // GEN-01: tells users that their account was suspended or reactivated.
    @Optional()
    private readonly notificationsService?: NotificationsService,
  ) {}

  /**
   * GEN-01: in-app notification for an account status change. A failure is
   * logged and never undoes the suspension or reactivation.
   */
  private async notifyAccountStatus(
    userId: string,
    suspended: boolean,
  ): Promise<void> {
    try {
      await this.notificationsService?.notify(userId, {
        type: suspended ? 'account_suspended' : 'account_reactivated',
        title: suspended
          ? 'Your account was suspended'
          : 'Your account was reactivated',
        message: suspended
          ? 'An administrator suspended your account. Contact support if you think this is a mistake.'
          : 'An administrator reactivated your account. You can use the platform again.',
      });
    } catch (error) {
      this.logger.warn(`Account status notification failed: ${String(error)}`);
    }
  }

  private generateTemporaryPassword(): string {
    let password: string;
    do {
      password = randomBytes(18).toString('base64url');
    } while (!/[A-Za-z]/.test(password) || !/\d/.test(password));
    return password;
  }

  // ACC-15: Suspend an account
  async suspendAccount(userId: string, accessToken: string) {
    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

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

    if (userId === admin._id.toString()) {
      throw new ForbiddenException('Cannot suspend your own account');
    }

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

    await this.auditLogsService?.recordAction(
      admin._id.toString(),
      'ACCOUNT_SUSPENDED',
      'User',
      target._id.toString(),
      { previousStatus: UserStatus.ACTIVE, newStatus: UserStatus.SUSPENDED },
    );
    await this.notifyAccountStatus(target._id.toString(), true);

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

  // ACC-16: Reactivate a suspended account
  async reactivateAccount(userId: string, accessToken: string) {
    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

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

    // Reactivate only suspended, non-admin accounts.
    // Use an atomic update to prevent concurrent status changes.
    const target = await this.userModel
      .findOneAndUpdate(
        {
          _id: userId,
          role: { $ne: UserRole.ADMIN },
          status: UserStatus.SUSPENDED,
        },
        {
          $set: {
            status: UserStatus.ACTIVE,
            failedLoginAttempts: 0,
            lockUntil: null,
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
        throw new ForbiddenException(
          'Cannot reactivate administrator accounts',
        );
      }

      if (existingAccount.status === UserStatus.ACTIVE) {
        throw new BadRequestException('Account is already active');
      }

      throw new BadRequestException(
        'Only suspended accounts can be reactivated',
      );
    }

    await this.auditLogsService?.recordAction(
      admin._id.toString(),
      'ACCOUNT_REACTIVATED',
      'User',
      target._id.toString(),
      { previousStatus: UserStatus.SUSPENDED, newStatus: UserStatus.ACTIVE },
    );
    await this.notifyAccountStatus(target._id.toString(), false);

    return {
      message: 'Account reactivated successfully',
      account: {
        id: target._id.toString(),
        name: target.name,
        email: target.email,
        role: target.role,
        status: target.status,
      },
    };
  }

  // ACC-14: List accounts with filters and pagination
  async listAccounts(
    query: {
      page?: string;
      limit?: string;
      search?: string;
      role?: string;
      status?: string;
    },
    accessToken: string,
  ) {
    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);
    const admin = await this.userModel.findById(session.userId).exec();

    if (!admin || admin.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Administrator account unavailable');
    }

    if (admin.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Administrator access required');
    }

    const parsePositiveInteger = (
      value: string | undefined,
      fallback: number,
      maximum: number,
    ): number => {
      if (value === undefined) return fallback;

      if (!/^[1-9]\d*$/.test(value)) {
        throw new BadRequestException('Invalid pagination parameters');
      }

      const parsed = Number(value);

      if (!Number.isSafeInteger(parsed) || parsed > maximum) {
        throw new BadRequestException('Invalid pagination parameters');
      }

      return parsed;
    };

    const page = parsePositiveInteger(query.page, 1, 1000000);
    const limit = parsePositiveInteger(query.limit, 10, 100);

    if (
      query.role &&
      !Object.values(UserRole).includes(query.role as UserRole)
    ) {
      throw new BadRequestException('Invalid role filter');
    }

    if (
      query.status &&
      !Object.values(UserStatus).includes(query.status as UserStatus)
    ) {
      throw new BadRequestException('Invalid status filter');
    }

    const filter: QueryFilter<User> = {};

    if (query.role) {
      filter.role = query.role as UserRole;
    }

    if (query.status) {
      filter.status = query.status as UserStatus;
    }

    const search = query.search?.trim();

    if (search) {
      if (search.length > 100) {
        throw new BadRequestException('Search term is too long');
      }

      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      filter.$or = [
        { name: { $regex: escapedSearch, $options: 'i' } },
        { email: { $regex: escapedSearch, $options: 'i' } },
      ];
    }

    const skip = (page - 1) * limit;

    const [accounts, total] = await Promise.all([
      this.userModel
        .find(filter)
        .select('name email role status createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      this.userModel.countDocuments(filter).exec(),
    ]);

    return {
      data: accounts.map((account) => ({
        id: account._id.toString(),
        name: account.name,
        email: account.email,
        role: account.role,
        status: account.status,
        createdAt: account.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // ACC-07a: Administrator password reset
  async resetUserPassword(userId: string, accessToken: string) {
    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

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

    // ACC-07a covers users and moderators, not administrators.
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

    if (!target) {
      throw new NotFoundException('User or moderator not found');
    }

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

    await this.auditLogsService?.recordAction(
      admin._id.toString(),
      'PASSWORD_RESET',
      'User',
      target._id.toString(),
      { role: target.role },
    );

    // Display once to the authorized admin; never log plaintext.
    return {
      message:
        'Temporary password generated. User must change it at next login.',
      userId: target._id.toString(),
      temporaryPassword,
      mustChangePassword: true,
    };
  }
}
