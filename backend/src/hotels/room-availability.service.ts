import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import {
  AvailabilityRangeType,
  RoomAvailability,
  RoomAvailabilityDocument,
} from './schemas/room-availability.schema';

/**
 * Booking statuses (strings of the hotel-bookings module) read here. The
 * hotel-bookings module imports this module, so its enum cannot be
 * imported back; the strings are fixed by HotelBookingStatus.
 */
export const BOOKING_CONFIRMED = 'Confirmed';
export const BOOKING_PENDING_PAYMENT = 'Pending Payment';
export const BOOKING_COMPLETED = 'Completed';

/** Collection written by the hotel-bookings module. */
const BOOKINGS_COLLECTION = 'hotelbookings';
/** One lock document per room; shared by holds and moderator changes. */
const ROOM_LOCKS_COLLECTION = 'hotelbooking_room_locks';

export interface DateRange {
  startDate: Date;
  endDate: Date;
}

export interface ReservationRecord {
  _id: Types.ObjectId;
  bookingReference?: string;
  status: string;
  checkInDate: Date;
  checkOutDate: Date;
  holdExpiresAt?: Date | null;
  rooms: { roomId: Types.ObjectId }[];
}

/**
 * True if the bookable ranges together cover every night of the stay
 * [checkIn, checkOut) with no gap. Ranges are half-open like stays: a range
 * 1-10 and a range 10-30 together cover a stay 5-15 (HTL-04 lets a
 * moderator define several non-overlapping ranges, so adjacent ones are
 * normal).
 */
export function coversStay(
  ranges: DateRange[],
  checkIn: Date,
  checkOut: Date,
): boolean {
  let coveredUntil = checkIn.getTime();
  const sorted = [...ranges].sort(
    (a, b) => a.startDate.getTime() - b.startDate.getTime(),
  );
  for (const range of sorted) {
    if (range.startDate.getTime() > coveredUntil) return false; // a gap
    coveredUntil = Math.max(coveredUntil, range.endDate.getTime());
    if (coveredUntil >= checkOut.getTime()) return true;
  }
  return coveredUntil >= checkOut.getTime();
}

/**
 * The ONE answer to "is this room free for these dates?" (HTL-11, HTL-15,
 * HTL-18), used by hotel search, the available-rooms list and the booking
 * hold, plus the per-room lock that moderator changes (HTL-04..06) and holds
 * share, so they cannot interleave.
 */
@Injectable()
export class RoomAvailabilityService {
  constructor(
    @InjectModel(RoomAvailability.name)
    private readonly availabilityModel: Model<RoomAvailabilityDocument>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /**
   * The rooms (of `roomIds`) that are free for the whole stay: covered by
   * bookable ranges (adjacent ranges count), no blocked range overlapping
   * it, and no Confirmed reservation or unexpired hold overlapping it.
   * Checks the dates only; callers check that rooms and hotels are active.
   */
  async freeRoomIds(
    roomIds: Types.ObjectId[],
    checkIn: Date,
    checkOut: Date,
    session?: ClientSession,
  ): Promise<Set<string>> {
    if (roomIds.length === 0) return new Set();

    // One after another: queries in one transaction must not run in
    // parallel on the same session.
    const bookable = await this.availabilityModel
      .find({
        roomId: { $in: roomIds },
        type: AvailabilityRangeType.BOOKABLE,
        startDate: { $lt: checkOut },
        endDate: { $gt: checkIn },
      })
      .select('roomId startDate endDate')
      .session(session ?? null)
      .lean();
    const blocked = await this.availabilityModel
      .find({
        roomId: { $in: roomIds },
        type: AvailabilityRangeType.BLOCKED,
        startDate: { $lt: checkOut },
        endDate: { $gt: checkIn },
      })
      .select('roomId')
      .session(session ?? null)
      .lean();
    const reservations = await this.overlappingReservations(
      roomIds,
      checkIn,
      checkOut,
      { session },
    );

    const rangesByRoom = new Map<string, DateRange[]>();
    for (const range of bookable) {
      const key = range.roomId.toString();
      rangesByRoom.set(key, [...(rangesByRoom.get(key) ?? []), range]);
    }
    const unavailable = new Set<string>([
      ...blocked.map((range) => range.roomId.toString()),
      ...reservations.flatMap((booking) =>
        booking.rooms.map((room) => room.roomId.toString()),
      ),
    ]);

    return new Set(
      roomIds
        .map((id) => id.toString())
        .filter(
          (id) =>
            !unavailable.has(id) &&
            coversStay(rangesByRoom.get(id) ?? [], checkIn, checkOut),
        ),
    );
  }

  /**
   * Reservations on any of the rooms that overlap [start, end): Confirmed,
   * and unexpired holds unless `holds` is false. `completed` adds past
   * stays (HTL-08 calendar).
   */
  async overlappingReservations(
    roomIds: Types.ObjectId[],
    start: Date,
    end: Date,
    options: {
      holds?: boolean;
      completed?: boolean;
      session?: ClientSession;
    } = {},
  ): Promise<ReservationRecord[]> {
    const statuses: Record<string, unknown>[] = [{ status: BOOKING_CONFIRMED }];
    if (options.holds ?? true) {
      statuses.push({
        status: BOOKING_PENDING_PAYMENT,
        holdExpiresAt: { $gt: new Date() },
      });
    }
    if (options.completed) {
      statuses.push({ status: BOOKING_COMPLETED });
    }
    return this.connection
      .collection<ReservationRecord>(BOOKINGS_COLLECTION)
      .find(
        {
          'rooms.roomId': { $in: roomIds },
          checkInDate: { $lt: end },
          checkOutDate: { $gt: start },
          $or: statuses,
        },
        { session: options.session },
      )
      .toArray();
  }

  /**
   * Runs `work` in ONE transaction holding the lock of every room. A hold
   * and a moderator change on the same room write the same lock document,
   * so MongoDB lets only one of them commit; the other is retried and then
   * sees the first one's result. Rooms are locked in a fixed order.
   */
  async withRoomLocks<T>(
    roomIds: Types.ObjectId[],
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const ids = [...new Set(roomIds.map((id) => id.toString()))]
      .sort()
      .map((id) => new Types.ObjectId(id));
    const locks = this.connection.collection(ROOM_LOCKS_COLLECTION);

    // Create missing lock documents first (outside the transaction).
    for (const _id of ids) {
      try {
        await locks.updateOne(
          { _id },
          { $setOnInsert: { version: 0 } },
          { upsert: true },
        );
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }

    return this.connection.transaction(async (session) => {
      for (const _id of ids) {
        await locks.updateOne({ _id }, { $inc: { version: 1 } }, { session });
      }
      return work(session);
    });
  }
}
