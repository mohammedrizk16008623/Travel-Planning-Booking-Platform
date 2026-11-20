import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { FlightBookingStatus } from '../flight-bookings/flight-bookings.constants';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { HotelBookingStatus } from '../hotel-bookings/hotel-bookings.constants';
import { HotelBooking } from '../hotel-bookings/schemas/hotel-booking.schema';
import { User, UserRole, UserStatus } from './schemas/user.schema';

export const BOOKINGS_BLOCK_DEACTIVATION =
  'You have upcoming confirmed bookings or a booking awaiting payment. Cancel them, or wait until they are over, before deactivating your account.';

/**
 * ACC-12: a registered user deactivates their own account.
 *
 * The account is kept (status "deactivated"), never deleted, so bookings,
 * payments and reviews keep a valid user reference. A deactivated account
 * cannot log in (AuthService only accepts active accounts) and the other
 * modules hide or anonymise its content: posts and public itineraries are
 * hidden, comments and reviews show "Deleted user".
 */
@Injectable()
export class AccountDeactivationService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    @InjectModel(FlightBooking.name)
    private readonly flightBookingModel: Model<FlightBooking>,
    @InjectModel(HotelBooking.name)
    private readonly hotelBookingModel: Model<HotelBooking>,
    private readonly activity: AccountActivityService,
  ) {}

  /**
   * The password is the confirmation: a deactivation cannot be triggered by
   * someone who only has the session (for example on a shared computer).
   */
  async deactivate(
    userId: string,
    password: string,
  ): Promise<{ message: string }> {
    const user = await this.userModel
      .findById(userId)
      .select('+passwordHash')
      .exec();

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User not found or account is inactive');
    }

    // Moderator and admin accounts are managed by an admin (ACC-13, ACC-15).
    if (user.role !== UserRole.USER) {
      throw new ForbiddenException(
        'Only registered users can deactivate their own account',
      );
    }

    if (!(await bcrypt.compare(password, user.passwordHash))) {
      throw new ForbiddenException('Password is incorrect');
    }

    await this.assertNoBlockingBookings(user._id);

    // Atomic: only if the account is unchanged since it was read. Ends the
    // session at the same time.
    const result = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        passwordHash: user.passwordHash,
      },
      {
        $set: {
          status: UserStatus.DEACTIVATED,
          refreshTokenHash: null,
          activeSessionId: null,
          lastSessionActivity: null,
        },
      },
    );

    if (result.matchedCount === 0) {
      throw new ConflictException(
        'Your account changed while it was being deactivated. Please try again.',
      );
    }

    // A booking made in the moment between the check and the update would
    // otherwise belong to a deactivated account; check again and undo.
    try {
      await this.assertNoBlockingBookings(user._id);
    } catch (error) {
      await this.userModel.updateOne(
        { _id: user._id, status: UserStatus.DEACTIVATED },
        { $set: { status: UserStatus.ACTIVE } },
      );
      throw error;
    }

    await this.activity.record(
      user._id,
      AccountActivityAction.ACCOUNT_DEACTIVATED,
    );
    return { message: 'Your account has been deactivated' };
  }

  /**
   * ACC-12: blocked while the user has an upcoming Confirmed booking (the
   * trip is not over yet). A booking still awaiting payment also blocks,
   * because paying it would confirm it after the account is gone.
   */
  private async assertNoBlockingBookings(userId: Types.ObjectId) {
    const now = new Date();
    const [flight, hotel] = await Promise.all([
      this.flightBookingModel
        .exists({
          userId,
          $or: [
            {
              status: FlightBookingStatus.CONFIRMED,
              arrivalTime: { $gt: now },
            },
            {
              status: FlightBookingStatus.PENDING_PAYMENT,
              holdExpiresAt: { $gt: now },
            },
          ],
        })
        .exec(),
      this.hotelBookingModel
        .exists({
          userId,
          $or: [
            {
              status: HotelBookingStatus.CONFIRMED,
              checkOutDate: { $gt: now },
            },
            {
              status: HotelBookingStatus.PENDING_PAYMENT,
              holdExpiresAt: { $gt: now },
            },
          ],
        })
        .exec(),
    ]);

    if (flight || hotel) {
      throw new ConflictException(BOOKINGS_BLOCK_DEACTIVATION);
    }
  }
}
