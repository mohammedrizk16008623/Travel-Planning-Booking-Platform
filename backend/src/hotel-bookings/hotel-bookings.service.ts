import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { ClientSession, Model, Types } from 'mongoose';
import { Hotel, HotelDocument } from '../hotels/schemas/hotel.schema';
import { Room, RoomDocument } from '../hotels/schemas/room.schema';
import { RoomAvailabilityService } from '../hotels/room-availability.service';
import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import { CreateHotelBookingDto } from './dto/hotel-booking.dto';
import {
  HOLD_MINUTES,
  HOTEL_NOTIFICATIONS_PORT,
  HotelBookingStatus,
} from './hotel-bookings.constants';
import type { NotificationsPort } from './hotel-bookings.constants';
import { round2, parseStay, startOfTodayUTC, toObjectId } from './date.util';
import {
  HotelBooking,
  HotelBookingDocument,
} from './schemas/hotel-booking.schema';

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: number } | null)?.code === 11000;
}

@Injectable()
export class HotelBookingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HotelBookingsService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(
    @InjectModel(HotelBooking.name)
    private readonly bookingModel: Model<HotelBookingDocument>,
    @InjectModel(Hotel.name) private readonly hotelModel: Model<HotelDocument>,
    @InjectModel(Room.name) private readonly roomModel: Model<RoomDocument>,
    // HTL-11/15/18: the same availability check as hotel search, and the
    // per-room lock shared with the moderator's changes (HTL-04..06).
    private readonly roomAvailability: RoomAvailabilityService,
    @Optional()
    @Inject(HOTEL_NOTIFICATIONS_PORT)
    private readonly notifications?: NotificationsPort,
  ) {}

  // ==========================================================================
  // Lifecycle sweeps (GEN-11): expire stale holds, complete finished stays
  // ==========================================================================

  onModuleInit() {
    // Besides the lazy checks done by every read, sweep once a minute.
    this.sweepTimer = setInterval(() => {
      void this.runSweeps();
    }, 60_000);
    this.sweepTimer.unref();
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  async runSweeps() {
    try {
      await this.expireStaleHolds();
      await this.markCompleted();
    } catch (error) {
      this.logger.warn(`Lifecycle sweep failed: ${String(error)}`);
    }
  }

  /** HTL-18: Pending Payment -> Expired once the 10-minute hold has passed. */
  async expireStaleHolds(): Promise<number> {
    const result = await this.bookingModel.updateMany(
      {
        status: HotelBookingStatus.PENDING_PAYMENT,
        holdExpiresAt: { $lte: new Date() },
      },
      { $set: { status: HotelBookingStatus.EXPIRED } },
    );
    return result.modifiedCount;
  }

  /** HTL-23: Confirmed -> Completed once the check-out date has passed. */
  async markCompleted(): Promise<number> {
    const result = await this.bookingModel.updateMany(
      {
        status: HotelBookingStatus.CONFIRMED,
        checkOutDate: { $lt: startOfTodayUTC() },
      },
      { $set: { status: HotelBookingStatus.COMPLETED } },
    );
    return result.modifiedCount;
  }

  // ==========================================================================
  // HTL-16 + HTL-18: book one or more rooms and hold them for 10 minutes
  // ==========================================================================

  /**
   * POST /api/hotel-bookings
   *
   * All selected rooms are held together as ONE Pending Payment reservation.
   * If any room is unavailable the whole request is rejected and nothing is
   * held (HTL-18). Runs in a transaction; rooms are locked in a fixed order
   * so two requests for the same room can never both succeed.
   */
  async createHold(userId: string, dto: CreateHotelBookingDto) {
    const { checkIn, checkOut, nights } = parseStay(dto.checkIn, dto.checkOut);
    const userObjectId = toObjectId(userId, 'user id');
    const hotelObjectId = toObjectId(dto.hotelId, 'hotelId');
    if (dto.acceptPolicies === true && !dto.policyUpdatedAt) {
      throw new BadRequestException(
        'policyUpdatedAt is required to accept the hotel policy',
      );
    }

    const rooms = dto.rooms.map((room) => ({
      roomId: room.roomId,
      adults: room.adults,
      childrenAges: room.childrenAges ?? [],
    }));

    // Cheap input checks first (HTL-16).
    if (new Set(rooms.map((r) => r.roomId)).size !== rooms.length) {
      throw new BadRequestException('The same room cannot be selected twice.');
    }
    if (rooms.some((r) => r.adults + r.childrenAges.length < 1)) {
      throw new BadRequestException(
        'Every selected room needs at least one guest.',
      );
    }
    if (rooms.reduce((sum, r) => sum + r.adults, 0) < 1) {
      throw new BadRequestException(
        'At least one adult is required per reservation (HTL-16).',
      );
    }

    await this.expireStaleHolds();

    const roomIds = rooms.map((r) => toObjectId(r.roomId, 'roomId'));

    // One transaction holding every room's lock: two requests for the same
    // room (or a hold and a moderator change) can never both succeed.
    const booking = await this.roomAvailability.withRoomLocks(
      roomIds,
      (session) =>
        this.holdInTransaction(session, {
          userObjectId,
          hotelObjectId,
          rooms,
          roomIds,
          checkIn,
          checkOut,
          nights,
          acceptPolicies: dto.acceptPolicies,
          policyUpdatedAt: dto.policyUpdatedAt,
        }),
    );
    return this.toHoldResponse(booking);
  }

  private async holdInTransaction(
    session: ClientSession,
    p: {
      userObjectId: Types.ObjectId;
      hotelObjectId: Types.ObjectId;
      rooms: { roomId: string; adults: number; childrenAges: number[] }[];
      roomIds: Types.ObjectId[];
      checkIn: Date;
      checkOut: Date;
      nights: number;
      acceptPolicies?: boolean;
      policyUpdatedAt?: string;
    },
  ): Promise<HotelBookingDocument> {
    const { roomIds, checkIn, checkOut, nights } = p;

    // 1. (The rooms are locked by withRoomLocks.)

    // 2. Hotel and rooms must exist and be active.
    const hotel = await this.hotelModel
      .findById(p.hotelObjectId)
      .session(session)
      .lean();
    if (!hotel || !hotel.isActive) {
      throw new NotFoundException('Active hotel not found.');
    }

    const policyVersion = hotel.policy?.updatedAt;
    let acceptedPolicyUpdatedAt: Date | null = null;
    if (p.acceptPolicies === true) {
      if (
        !(policyVersion instanceof Date) ||
        Number.isNaN(policyVersion.getTime())
      ) {
        throw new ConflictException('Hotel policy version is unavailable');
      }
      if (p.policyUpdatedAt !== policyVersion.toISOString()) {
        throw new ConflictException(
          'Hotel policy changed. Review the current policy and accept it again.',
        );
      }
      acceptedPolicyUpdatedAt = policyVersion;
    }

    const dbRooms = await this.roomModel
      .find({ _id: { $in: roomIds }, hotelId: p.hotelObjectId })
      .session(session)
      .lean();
    if (dbRooms.length !== roomIds.length) {
      throw new NotFoundException(
        'One or more selected rooms do not belong to this hotel.',
      );
    }
    const roomById = new Map(dbRooms.map((r) => [r._id.toString(), r]));

    // 3. Guests per room must fit the room's maximum occupancy (HTL-16).
    for (const requested of p.rooms) {
      const room = roomById.get(requested.roomId);
      if (!room) throw new NotFoundException('Room not found.');
      if (!room.isActive) {
        throw new ConflictException(
          `Room ${room.roomNumber} is not available.`,
        );
      }
      const guests = requested.adults + requested.childrenAges.length;
      if (guests > room.maxOccupancy) {
        throw new BadRequestException(
          `Room ${room.roomNumber} allows at most ${room.maxOccupancy} guests (HTL-16).`,
        );
      }
    }

    // 4 + 5. Every room must be free for the whole stay: covered by
    //    bookable ranges (adjacent ranges count), not blocked, and no
    //    Confirmed reservation or unexpired hold (same check as search).
    const free = await this.roomAvailability.freeRoomIds(
      roomIds,
      checkIn,
      checkOut,
      session,
    );
    for (const room of dbRooms) {
      if (!free.has(room._id.toString())) {
        throw new ConflictException(
          `Room ${room.roomNumber} is not available for the selected dates; nothing was held (HTL-18).`,
        );
      }
    }

    // 6. Create the single Pending Payment reservation (all rooms together).
    //    Prices are copied now, so later price changes do not affect it.
    const bookedRooms = p.rooms.map((requested) => {
      const room = roomById.get(requested.roomId)!;
      return {
        roomId: room._id,
        roomNumber: room.roomNumber,
        roomType: room.type,
        adults: requested.adults,
        childrenAges: requested.childrenAges,
        pricePerNight: room.pricePerNight,
        subtotal: round2(room.pricePerNight * nights),
      };
    });
    const totalPrice = round2(
      bookedRooms.reduce((sum, room) => sum + room.subtotal, 0),
    );

    const [booking] = await this.bookingModel.create(
      [
        {
          userId: p.userObjectId,
          hotelId: p.hotelObjectId,
          rooms: bookedRooms,
          checkInDate: checkIn,
          checkOutDate: checkOut,
          nights,
          totalPrice,
          status: HotelBookingStatus.PENDING_PAYMENT,
          holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60 * 1000),

          currency: PLATFORM_CURRENCY,
          policiesAcceptedAt: acceptedPolicyUpdatedAt ? new Date() : null,
          acceptedPolicyUpdatedAt,
          ...(acceptedPolicyUpdatedAt
            ? { acceptedCancellationTiers: tiersOf(hotel.policy) }
            : {}),
        },
      ],
      { session },
    );

    // HTL-06 (deleting rooms is only allowed if never reserved).
    await this.roomModel.updateMany(
      { _id: { $in: roomIds }, hasBeenReserved: { $ne: true } },
      { $set: { hasBeenReserved: true } },
      { session },
    );

    return booking;
  }

  // ==========================================================================
  // HTL-17: confirmation after successful payment (called by the payments code)
  // ==========================================================================

  /**
   * PAY-01: Confirm a hotel booking using an authenticated
   * Stripe webhook's PaymentIntent ID.
   *
   * Coordinate confirmation with concurrent provider deactivation (ACC-15).
   */
  async confirmPaymentForStripe(
    bookingId: string,
    stripePaymentIntentId: string,
  ): Promise<'confirmed' | 'expired'> {
    const _id = toObjectId(bookingId, 'booking id');

    if (!/^pi_[A-Za-z0-9_]+$/.test(stripePaymentIntentId)) {
      throw new BadRequestException('Invalid Stripe PaymentIntent ID');
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const confirmed = await this.bookingModel.db.transaction(
          async (session) => {
            const pending = {
              _id,
              status: HotelBookingStatus.PENDING_PAYMENT,
              holdExpiresAt: { $gt: new Date() },
              stripePaymentIntentId: { $exists: false },
            };
            const hold = await this.bookingModel
              .findOne(pending)
              .select('hotelId')
              .session(session)
              .lean()
              .exec();
            if (!hold) return null;

            // A write forces a retry if the admin deactivates the hotel
            // concurrently. Leave its public profile and policy dates alone.
            const active = await this.hotelModel.updateOne(
              { _id: hold.hotelId, isActive: true },
              { $inc: { __v: 1 } },
              { session, timestamps: false },
            );
            const now = new Date();
            if (!active.matchedCount) {
              await this.bookingModel.updateOne(
                pending,
                {
                  $set: {
                    status: HotelBookingStatus.EXPIRED,
                    holdExpiresAt: now,
                  },
                },
                { session },
              );
              return null;
            }
            return this.bookingModel.findOneAndUpdate(
              { ...pending, holdExpiresAt: { $gt: now } },
              {
                $set: {
                  status: HotelBookingStatus.CONFIRMED,
                  stripePaymentIntentId,
                  bookingReference: this.generateReference(),
                  confirmedAt: now,
                },
              },
              { new: true, session },
            );
          },
        );

        if (confirmed) {
          await this.notifyConfirmed(confirmed);
          return 'confirmed';
        }

        const existing = await this.bookingModel.findById(_id);

        if (!existing) {
          throw new NotFoundException('Hotel booking not found');
        }

        // A duplicate webhook for the same payment is safe.
        if (
          existing.status === HotelBookingStatus.CONFIRMED ||
          existing.status === HotelBookingStatus.COMPLETED
        ) {
          if (existing.stripePaymentIntentId === stripePaymentIntentId) {
            return 'confirmed';
          }

          // Never confirm two different payments for
          // the same booking.
          throw new ConflictException(
            'Booking was confirmed using another payment',
          );
        }

        // Expired, cancelled, or an elapsed pending hold.
        // PAY-01 will initiate its late-payment refund flow.
        return 'expired';
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          continue;
        }

        throw error;
      }
    }

    throw new ConflictException('Unable to allocate unique booking reference');
  }

  // Helpers

  private generateReference(): string {
    return `HTL-${randomBytes(5).toString('hex').toUpperCase()}`;
  }

  /**
   * HTL-17: in-app notification with the reservation details (hotel, dates,
   * rooms, total). A failure is logged and never undoes the confirmation.
   */
  private async notifyConfirmed(booking: HotelBookingDocument) {
    try {
      const hotel = await this.hotelModel
        .findById(booking.hotelId)
        .select('name')
        .lean();
      const hotelName = hotel?.name ?? 'your hotel';
      const checkIn = booking.checkInDate.toISOString().slice(0, 10);
      const checkOut = booking.checkOutDate.toISOString().slice(0, 10);
      const rooms = booking.rooms.map((room) => room.roomNumber);
      const total = `${booking.totalPrice}${booking.currency ? ` ${booking.currency}` : ''}`;
      await this.notifications?.notify(booking.userId.toString(), {
        type: 'hotel_booking_confirmed',
        title: 'Hotel reservation confirmed',
        message: `Your reservation ${booking.bookingReference} at ${hotelName} is confirmed: ${checkIn} to ${checkOut} (${booking.nights} night${booking.nights === 1 ? '' : 's'}), room${rooms.length === 1 ? '' : 's'} ${rooms.join(', ')}, total ${total}.`,
        data: {
          bookingId: booking._id.toString(),
          bookingReference: booking.bookingReference,
          hotelId: booking.hotelId.toString(),
          hotelName,
          checkInDate: checkIn,
          checkOutDate: checkOut,
          nights: booking.nights,
          rooms,
          totalPrice: booking.totalPrice,
          currency: booking.currency ?? null,
        },
      });
    } catch (error) {
      this.logger.warn(`Confirmation notification failed: ${String(error)}`);
    }
  }

  private toHoldResponse(booking: HotelBookingDocument) {
    return {
      id: booking._id.toString(),
      status: booking.status,
      hotelId: booking.hotelId.toString(),
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
      nights: booking.nights,
      rooms: booking.rooms,
      totalPrice: booking.totalPrice,
      currency: booking.currency ?? null,
      policiesAcceptedAt: booking.policiesAcceptedAt ?? null,
      acceptedPolicyUpdatedAt: booking.acceptedPolicyUpdatedAt ?? null,
      holdExpiresAt: booking.holdExpiresAt,
      holdMinutes: HOLD_MINUTES,
    };
  }
}

/** HTL-21: a plain copy of a hotel policy's refund tiers, kept on the booking. */
function tiersOf(
  policy:
    | {
        cancellationTiers?: {
          daysBeforeCheckIn: number;
          refundPercentage: number;
        }[];
      }
    | null
    | undefined,
) {
  return (policy?.cancellationTiers ?? []).map((t) => ({
    daysBeforeCheckIn: t.daysBeforeCheckIn,
    refundPercentage: t.refundPercentage,
  }));
}
