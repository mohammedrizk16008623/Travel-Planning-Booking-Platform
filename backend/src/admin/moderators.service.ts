import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Connection, Model, Types } from 'mongoose';
import { Airline } from '../airlines/schemas/airline.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AuditLogsService } from './audit-logs.service';
import { NotificationEmailService } from '../notifications/notification-email.service';
import { CreateModeratorDto } from './dto/create-moderator.dto';

/** The provider a moderator role is linked to (ACC-13). */
const PROVIDER_LABEL = {
  [UserRole.HOTEL_MODERATOR]: 'Hotel',
  [UserRole.AIRLINE_MODERATOR]: 'Airline',
} as const;

@Injectable()
export class ModeratorsService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    @InjectModel(Hotel.name)
    private readonly hotelModel: Model<Hotel>,
    @InjectModel(Airline.name)
    private readonly airlineModel: Model<Airline>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly auditLogs: AuditLogsService,
    @Optional() private readonly email?: NotificationEmailService,
  ) {}

  /**
   * ACC-13: creates a hotel or airline moderator linked to exactly one
   * provider that has no moderator yet. The account and the link are written
   * in ONE transaction: there is never a moderator without its provider, nor
   * a provider pointing at a moderator that does not exist.
   */
  async createModerator(dto: CreateModeratorDto, adminId: string) {
    const name = dto.name.trim();
    const email = dto.email.trim().toLowerCase();
    const label = PROVIDER_LABEL[dto.role];
    const providerId = new Types.ObjectId(dto.providerId);
    // Both provider models share the fields used here (moderatorId).
    const providerModel = (
      dto.role === UserRole.HOTEL_MODERATOR
        ? this.hotelModel
        : this.airlineModel
    ) as Model<{ moderatorId: Types.ObjectId | null }>;

    // Early, friendly errors; the transaction below re-checks atomically.
    const provider = await providerModel
      .findById(providerId)
      .select('moderatorId')
      .lean()
      .exec();
    if (!provider) {
      throw new NotFoundException(`${label} not found`);
    }
    if (provider.moderatorId) {
      throw new ConflictException(`${label} already has a moderator`);
    }
    if (await this.userModel.exists({ email }).exec()) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(dto.temporaryPassword, 12);
    const moderatorId = new Types.ObjectId();

    try {
      await this.connection.transaction(async (session) => {
        await this.userModel.create(
          [
            {
              _id: moderatorId,
              name,
              email,
              passwordHash,
              role: dto.role,
              status: UserStatus.ACTIVE,
              // Created by an admin, not through the registration form.
              termsAccepted: false,
              privacyAccepted: false,
              mustChangePassword: true,
            },
          ],
          { session },
        );

        const linked = await providerModel
          .updateOne(
            { _id: providerId, moderatorId: null },
            { $set: { moderatorId } },
            { session },
          )
          .exec();
        if (linked.matchedCount === 0) {
          throw new ConflictException(`${label} already has a moderator`);
        }
      });
    } catch (error) {
      if ((error as { code?: unknown }).code === 11000) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }

    // GEN-07: admin actions are audit-logged.
    await this.auditLogs.recordAction(
      adminId,
      'MODERATOR_CREATED',
      'User',
      moderatorId.toString(),
      { role: dto.role, providerType: label, providerId: dto.providerId },
    );
    await this.email?.sendModeratorInvitation(email, name);

    return {
      message: `${label} moderator created successfully`,
      moderator: {
        id: moderatorId.toString(),
        name,
        email,
        role: dto.role,
        status: UserStatus.ACTIVE,
        providerId: dto.providerId,
        mustChangePassword: true,
      },
    };
  }
}
