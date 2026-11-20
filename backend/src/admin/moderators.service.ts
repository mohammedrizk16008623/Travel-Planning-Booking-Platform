import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { CreateModeratorDto } from './dto/create-moderator.dto';

@Injectable()
export class ModeratorsService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    @InjectModel(Hotel.name)
    private readonly hotelModel: Model<Hotel>,
  ) {}

  async createModerator(dto: CreateModeratorDto) {
    const name = dto.name?.trim();
    const email = dto.email?.trim().toLowerCase();

    if (!name || !email) {
      throw new BadRequestException('Name and email are required');
    }

    if (dto.role === UserRole.AIRLINE_MODERATOR) {
      throw new NotImplementedException(
        'Airline provider assignment is not implemented yet',
      );
    }

    if (dto.role !== UserRole.HOTEL_MODERATOR) {
      throw new BadRequestException('Invalid moderator role');
    }

    if (!Types.ObjectId.isValid(dto.providerId)) {
      throw new BadRequestException('Invalid provider ID');
    }

    const hotel = await this.hotelModel.findById(dto.providerId).exec();

    if (!hotel) {
      throw new NotFoundException('Hotel not found');
    }

    if (hotel.moderatorId) {
      throw new ConflictException('Hotel already has a moderator');
    }

    const existing = await this.userModel.findOne({ email }).exec();

    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const temporaryPassword = randomBytes(18).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);

    let moderator: InstanceType<Model<User>>;

    try {
      moderator = await this.userModel.create({
        name,
        email,
        passwordHash,
        role: UserRole.HOTEL_MODERATOR,
        status: UserStatus.ACTIVE,
        termsAccepted: false,
        privacyAccepted: false,
        mustChangePassword: true,
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 11000) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }

    try {
      const updatedHotel = await this.hotelModel
        .findOneAndUpdate(
          {
            _id: hotel._id,
            moderatorId: null,
          },
          {
            $set: {
              moderatorId: moderator._id,
            },
          },
          { new: true },
        )
        .exec();

      if (!updatedHotel) {
        throw new ConflictException('Hotel already has a moderator');
      }
    } catch (error) {
      // Compensate for an unsuccessful provider assignment.
      await this.userModel.deleteOne({ _id: moderator._id });
      throw error;
    }

    return {
      message: 'Hotel moderator created successfully',
      moderator: {
        id: moderator._id.toString(),
        name: moderator.name,
        email: moderator.email,
        role: moderator.role,
        status: moderator.status,
        providerId: hotel._id.toString(),
        mustChangePassword: true,
      },
      temporaryPassword,
    };
  }
}
