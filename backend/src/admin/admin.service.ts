import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  ConflictException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Connection, isValidObjectId, Model } from 'mongoose';
import { AuthService } from '../auth/auth.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { CreateModeratorDto, ModeratorRole } from './dto/create-moderator.dto';

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,

    private readonly authService: AuthService,

    @InjectModel(Hotel.name)
    private readonly hotelModel: Model<Hotel>,

    @InjectConnection()
    private readonly connection: Connection,
  ) {}

  private generateTemporaryPassword(): string {
    let password: string;
    do {
      password = randomBytes(18).toString('base64url');
    } while (!/[A-Za-z]/.test(password) || !/\d/.test(password));
    return password;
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

  async createModerator(
    createModeratorDto: CreateModeratorDto,
    accessToken: string,
  ) {
    // 1. Require an authenticated session.
    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    // 2. Verify the access token and session.
    const session = await this.authService.verifyAccessToken(accessToken);

    // 3. Retrieve the administrator's account.
    const admin = await this.userModel.findById(session.userId).exec();

    // 4. Ensure the administrator account is active.
    if (!admin || admin.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Administrator account unavailable');
    }

    // 5. Only administrators can create moderators.
    if (admin.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Administrator access required');
    }

    // 6. Normalize the moderator's email.
    const normalizedEmail = createModeratorDto.email.trim().toLowerCase();

    // 7. Reject an email that is already registered.
    const existingUser = await this.userModel
      .findOne({ email: normalizedEmail })
      .exec();

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    // 8. Airline integration is not available yet.
    if (createModeratorDto.role === ModeratorRole.AIRLINE_MODERATOR) {
      throw new BadRequestException(
        'Airline moderator creation is not yet supported',
      );
    }

    // 9. Verify that the selected hotel exists.
    const hotel = await this.hotelModel
      .findById(createModeratorDto.providerId)
      .exec();

    if (!hotel) {
      throw new NotFoundException('Hotel not found');
    }

    // 10. Prevent assigning a second moderator to the same hotel.
    if (hotel.moderatorId) {
      throw new ConflictException('Hotel already has an assigned moderator');
    }

    // 11. Hash the administrator-provided temporary password.
    const passwordHash = await bcrypt.hash(
      createModeratorDto.temporaryPassword,
      12,
    );

    // 12. Create the account and assign its hotel atomically.
    const dbSession = await this.connection.startSession();

    try {
      let createdModeratorId = '';

      await dbSession.withTransaction(async () => {
        const [moderator] = await this.userModel.create(
          [
            {
              name: createModeratorDto.name.trim(),
              email: normalizedEmail,
              passwordHash,
              role: UserRole.HOTEL_MODERATOR,
              status: UserStatus.ACTIVE,
              termsAccepted: false,
              privacyAccepted: false,
              mustChangePassword: true,
            },
          ],
          { session: dbSession },
        );

        const assignment = await this.hotelModel.updateOne(
          {
            _id: createModeratorDto.providerId,
            moderatorId: null,
          },
          {
            $set: { moderatorId: moderator._id },
          },
          { session: dbSession },
        );

        if (assignment.matchedCount !== 1) {
          throw new ConflictException(
            'Hotel is unavailable or already has a moderator',
          );
        }

        createdModeratorId = moderator._id.toString();
      });

      return {
        message: 'Hotel moderator created successfully',
        moderator: {
          id: createdModeratorId,
          name: createModeratorDto.name.trim(),
          email: normalizedEmail,
          role: UserRole.HOTEL_MODERATOR,
          providerId: createModeratorDto.providerId,
          mustChangePassword: true,
        },
      };
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    } finally {
      await dbSession.endSession();
    }
  }
}
