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
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { Hotel, HotelDocument } from '../hotels/schemas/hotel.schema';
import { Room, RoomDocument } from '../hotels/schemas/room.schema';
import {
  AvailabilityRangeType,
  RoomAvailability,
  RoomAvailabilityDocument,
} from '../hotels/schemas/room-availability.schema';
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

const ROOM_LOCKS_COLLECTION = 'hotelbooking_room_locks';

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
    @InjectModel(RoomAvailability.name)
    private readonly availabilityModel: Model<RoomAvailabilityDocument>,
    @InjectConnection() private readonly connection: Connection,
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
      throw new BadRequestException('Every selected room needs at least one guest.');
    }
    if (rooms.reduce((sum, r) => sum + r.adults, 0) < 1) {
      throw new BadRequestException(
        'At least one adult is required per reservation (HTL-16).',
      );
    }

    await this.expireStaleHolds();

    const roomIds = rooms
      .map((r) => toObjectId(r.roomId, 'roomId'))
      .sort((a, b) => a.toString().localeCompare(b.toString()));
    await this.ensureLocks(roomIds);

    const session = await this.connection.startSession();
    try {
      let booking!: HotelBookingDocument;
      await session.withTransaction(async () => {
        booking = await this.holdInTransaction(session, {
          userObjectId,
          hotelObjectId,
          rooms,
          roomIds,
          checkIn,
          checkOut,
          nights,
          acceptPolicies: dto.acceptPolicies,
        });
      });
      return this.toHoldResponse(booking);
    } finally {
      await session.endSession();
    }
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
    },
  ): Promise<HotelBookingDocument> {
    const { roomIds, checkIn, checkOut, nights } = p;

    // 1. Lock every room (always in the same order). Two concurrent requests
    //    touching the same room write the same lock document, so one of them
    //    is aborted and retried, and then sees the other's reservation.
    for (const id of roomIds) {
      await this.locks().updateOne(
        { _id: id },
        { $inc: { version: 1 } },
        { session },
      );
    }

    // 2. Hotel and rooms must exist and be active.
    const hotel = await this.hotelModel
      .findById(p.hotelObjectId)
      .session(session)
      .lean();
    if (!hotel || !hotel.isActive) {
      throw new NotFoundException('Active hotel not found.');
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
        throw new ConflictException(`Room ${room.roomNumber} is not available.`);
      }
      const guests = requested.adults + requested.childrenAges.length;
      if (guests > room.maxOccupancy) {
        throw new BadRequestException(
          `Room ${room.roomNumber} allows at most ${room.maxOccupancy} guests (HTL-16).`,
        );
      }
    }

    // 4. Every room needs a bookable window covering the whole stay, and no
    //    blocked range overlapping it (same rules as HotelsService).
    const windows = await this.availabilityModel
      .find({
        roomId: { $in: roomIds },
        type: AvailabilityRangeType.BOOKABLE,
        startDate: { $lte: checkIn },
        endDate: { $gte: checkOut },
      })
      .select('roomId')
      .session(session)
      .lean();
    const bookable = new Set(windows.map((w) => w.roomId.toString()));

    const blockedRanges = await this.availabilityModel
      .find({
        roomId: { $in: roomIds },
        type: AvailabilityRangeType.BLOCKED,
        startDate: { $lt: checkOut },
        endDate: { $gt: checkIn },
      })
      .select('roomId')
      .session(session)
      .lean();
    const blocked = new Set(blockedRanges.map((b) => b.roomId.toString()));

    for (const room of dbRooms) {
      const id = room._id.toString();
      if (!bookable.has(id) || blocked.has(id)) {
        throw new ConflictException(
          `Room ${room.roomNumber} is not available for the selected dates; nothing was held (HTL-18).`,
        );
      }
    }

    // 5. No overlap with a Confirmed reservation or an unexpired hold.
    const overlapping = await this.bookingModel
      .find({
        'rooms.roomId': { $in: roomIds },
        checkInDate: { $lt: checkOut },
        checkOutDate: { $gt: checkIn },
        $or: [
          { status: HotelBookingStatus.CONFIRMED },
          {
            status: HotelBookingStatus.PENDING_PAYMENT,
            holdExpiresAt: { $gt: new Date() },
          },
        ],
      })
      .select('_id')
      .session(session)
      .lean();
    if (overlapping.length > 0) {
      throw new ConflictException(
        'One or more selected rooms are no longer available for these dates; nothing was held (HTL-18).',
      );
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


    // Currency is trusted server configuration, not client input.
    // If unconfigured, legacy hotel holds can still be created,
    // but PAY-01 will reject them as unpayable.
    const bookingCurrency = process.env.PAYMENT_BOOKING_CURRENCY
      ?.trim()
      .toUpperCase();

    // Explicit acceptance applies to the policy version
    // that was loaded in this booking transaction.
    const acceptedAt = p.acceptPolicies === true ? new Date() : null;

    const policyVersion = hotel.policy?.updatedAt ?? null;

    if (
      acceptedAt &&
      (!(policyVersion instanceof Date) ||
        Number.isNaN(policyVersion.getTime()))
    ) {
      throw new ConflictException(
        'Hotel policy version is unavailable',
      );
    }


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

          currency: bookingCurrency,
          policiesAcceptedAt: acceptedAt,
          acceptedPolicyUpdatedAt: acceptedAt
            ? policyVersion
            : null,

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
   * Called by the payments module once Stripe confirms the payment (PAY-01).
   * Sets the whole reservation to Confirmed and gives it a unique reference.
   * Safe to call twice (e.g. a webhook retry): an already Confirmed
   * reservation is returned unchanged.
   */
  async confirmPayment(bookingId: string): Promise<HotelBookingDocument> {
    const _id = toObjectId(bookingId, 'booking id');

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const confirmed = await this.bookingModel.findOneAndUpdate(
          {
            _id,
            status: HotelBookingStatus.PENDING_PAYMENT,
            holdExpiresAt: { $gt: new Date() },
          },
          {
            $set: {
              status: HotelBookingStatus.CONFIRMED,
              bookingReference: this.generateReference(),
              confirmedAt: new Date(),
            },
          },
          { new: true },
        );

        if (confirmed) {
          await this.notifyConfirmed(confirmed);
          return confirmed;
        }

        const existing = await this.bookingModel.findById(_id);
        if (!existing) throw new NotFoundException('Reservation not found.');
        if (existing.status === HotelBookingStatus.CONFIRMED) return existing;
        throw new ConflictException(
          'The reservation is no longer awaiting payment (the hold expired or it was already processed).',
        );
      } catch (error) {
        if (isDuplicateKeyError(error)) continue; // reference collision: retry
        throw error;
      }
    }
    throw new ConflictException(
      'Could not generate a unique booking reference. Please retry.',
    );
  }


  /**
   * PAY-01: Confirm a hotel booking using an authenticated
   * Stripe webhook's PaymentIntent ID.
   *
   * A single conditional MongoDB update decides whether
   * confirmation or expiry wins.
   */
  async confirmPaymentForStripe(
    bookingId: string,
    stripePaymentIntentId: string,
  ): Promise<'confirmed' | 'expired'> {
    const _id = toObjectId(bookingId, 'booking id');

    if (
      !/^pi_[A-Za-z0-9_]+$/.test(stripePaymentIntentId)
    ) {
      throw new BadRequestException(
        'Invalid Stripe PaymentIntent ID',
      );
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const now = new Date();

        const confirmed =
          await this.bookingModel.findOneAndUpdate(
            {
              _id,
              status: HotelBookingStatus.PENDING_PAYMENT,
              holdExpiresAt: { $gt: now },
              stripePaymentIntentId: { $exists: false },
            },
            {
              $set: {
                status: HotelBookingStatus.CONFIRMED,
                stripePaymentIntentId,
                bookingReference: this.generateReference(),
                confirmedAt: now,
              },
            },
            { new: true },
          );

        if (confirmed) {
          await this.notifyConfirmed(confirmed);
          return 'confirmed';
        }

        const existing = await this.bookingModel.findById(_id);

        if (!existing) {
          throw new NotFoundException(
            'Hotel booking not found',
          );
        }

        // A duplicate webhook for the same payment is safe.
        if (
          existing.status === HotelBookingStatus.CONFIRMED ||
          existing.status === HotelBookingStatus.COMPLETED
        ) {
          if (
            existing.stripePaymentIntentId ===
            stripePaymentIntentId
          ) {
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

    throw new ConflictException(
      'Unable to allocate unique booking reference',
    );
  }


  // Helpers

  private locks() {
    return this.connection.collection(ROOM_LOCKS_COLLECTION);
  }

  /** Makes sure each room has a lock document (outside the transaction). */
  private async ensureLocks(roomIds: Types.ObjectId[]) {
    for (const id of roomIds) {
      try {
        await this.locks().updateOne(
          { _id: id },
          { $setOnInsert: { version: 0 } },
          { upsert: true },
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
  }

  private generateReference(): string {
    return `HTL-${randomBytes(5).toString('hex').toUpperCase()}`;
  }

  private async notifyConfirmed(booking: HotelBookingDocument) {
    try {
      await this.notifications?.notify(booking.userId.toString(), {
        type: 'hotel_booking_confirmed',
        title: 'Hotel reservation confirmed',
        message: `Your reservation ${booking.bookingReference} is confirmed.`,
        data: { bookingId: booking._id.toString() },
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
      holdExpiresAt: booking.holdExpiresAt,
      holdMinutes: HOLD_MINUTES,
    };
  }
}