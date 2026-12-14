import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { paginateList } from '../common/list-pagination';
import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import { Hotel, HotelDocument } from './schemas/hotel.schema';
import { Room, RoomDocument, RoomType } from './schemas/room.schema';
import {
  AvailabilityRangeType,
  RoomAvailability,
  RoomAvailabilityDocument,
} from './schemas/room-availability.schema';
import { CreateHotelDto, UpdateHotelDto } from './dto/create-hotel.dto';
import { CreateRoomDto, UpdateRoomDto } from './dto/room.dto';
import { UpdateHotelPolicyDto } from './dto/hotel-policy.dto';
import {
  CreateRoomAvailabilityDto,
  UpdateRoomAvailabilityDto,
} from './dto/room-availability.dto';
import { SearchHotelsQueryDto } from './dto/search-hotel.dto';
import {
  coversStay,
  RoomAvailabilityService,
} from './room-availability.service';

/** Strict calendar date (no time part), as every date in this module. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A free room as offered for a stay, with the price for the whole stay. */
type FreeRoom = {
  roomId: Types.ObjectId;
  roomNumber: string;
  type: RoomType;
  beds: number;
  maxOccupancy: number;
  pricePerNight: number;
};

/**
 * HTL-11 / HTL-12: the cheapest room that can be part of a booking of
 * `roomsRequested` free rooms for `guests` people: the room plus the
 * largest other free rooms must hold everyone. For 1 room and 4 guests that
 * is the cheapest room for at least 4; a 2-person room is left out.
 * Returns null if no combination of free rooms holds the guests.
 */
export function cheapestQualifyingPrice(
  freeRooms: { maxOccupancy: number; pricePerNight: number }[],
  roomsRequested: number,
  guests: number,
): number | null {
  if (freeRooms.length < roomsRequested) return null;
  let cheapest: number | null = null;
  freeRooms.forEach((room, index) => {
    const others = freeRooms
      .filter((_, i) => i !== index)
      .map((other) => other.maxOccupancy)
      .sort((a, b) => b - a)
      .slice(0, roomsRequested - 1)
      .reduce((sum, occupancy) => sum + occupancy, 0);
    if (
      room.maxOccupancy + others >= guests &&
      (cheapest === null || room.pricePerNight < cheapest)
    ) {
      cheapest = room.pricePerNight;
    }
  });
  return cheapest;
}

/**
 * What the public sees of a hotel: everything except internal fields (the
 * assigned moderator's account id).
 */
function publicHotel<T extends { moderatorId?: unknown }>(hotel: T) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { moderatorId, ...rest } = hotel;
  return rest;
}

type AvailableRoom = {
  roomId: Types.ObjectId;
  roomNumber: string;
  type: RoomType;
  beds: number;
  maxOccupancy: number;
  pricePerNight: number;
  nights: number;
  totalStayPrice: number;
  currency: typeof PLATFORM_CURRENCY;
};

export type HotelDetails = Omit<Hotel, 'moderatorId'> & {
  _id: Types.ObjectId;
  currency: typeof PLATFORM_CURRENCY;
  availableRooms?: AvailableRoom[];
  availableRoomsPagination?: ReturnType<
    typeof paginateList<AvailableRoom>
  >['meta'];
};

/** GET /api/hotels/mine: the moderator's hotel with every room and its upcoming ranges. */
export type ModeratorHotel = HotelDetails & {
  rooms: Array<{
    _id: Types.ObjectId;
    roomNumber: string;
    type: RoomType;
    beds: number;
    maxOccupancy: number;
    pricePerNight: number;
    isActive: boolean;
    hasBeenReserved: boolean;
    ranges: Array<{
      _id: Types.ObjectId;
      type: AvailabilityRangeType;
      startDate: Date;
      endDate: Date;
      reason: string | null;
    }>;
  }>;
};

type RoomCalendarEntry = {
  roomId: Types.ObjectId;
  roomNumber: string;
  type: RoomType;
  isActive: boolean;
  status: 'Available' | 'Booked' | 'Blocked';
  reservationReferences: string[];
  blockedRanges: unknown[];
};

@Injectable()
export class HotelsService {
  constructor(
    @InjectModel(Hotel.name) private readonly hotelModel: Model<HotelDocument>,
    @InjectModel(Room.name) private readonly roomModel: Model<RoomDocument>,
    @InjectModel(RoomAvailability.name)
    private readonly availabilityModel: Model<RoomAvailabilityDocument>,
    private readonly roomAvailability: RoomAvailabilityService,
  ) {}

  // ============================================================================
  // HELPER METHODS (Date Normalization & Moderator Ownership Verification)
  // ============================================================================

  /**
   * Parses a calendar date 'YYYY-MM-DD' to UTC midnight. Anything else
   * (other formats, impossible dates like 2026-02-30, a missing value) is a
   * 400, never a 500.
   */
  private parseDate(value: unknown, field: string): Date {
    if (typeof value !== 'string' || !DATE_ONLY.test(value)) {
      throw new BadRequestException(`${field} must be a date (YYYY-MM-DD).`);
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      throw new BadRequestException(`${field} is not a valid date.`);
    }
    return date;
  }

  /**
   * Validates that checkOut > checkIn and optionally that checkIn is not in the past (HTL-11)
   */
  private validateDateRange(
    checkInStr: string,
    checkOutStr: string,
    disallowPast = true,
  ) {
    const checkIn = this.parseDate(checkInStr, 'checkIn');
    const checkOut = this.parseDate(checkOutStr, 'checkOut');

    if (checkOut <= checkIn) {
      throw new BadRequestException(
        'Check-out date must be after check-in date.',
      );
    }

    if (disallowPast) {
      const now = new Date();
      const todayUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      if (checkIn < todayUtc) {
        throw new BadRequestException('Check-in date cannot be in the past.');
      }
    }

    const nights = Math.round(
      (checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24),
    );
    return { checkIn, checkOut, nights };
  }

  /**
   * Converts a path id to an ObjectId, rejecting malformed ids with 400.
   * `new Types.ObjectId('abc')` throws a BSONError, which Nest would
   * otherwise turn into a 500 Internal Server Error.
   */
  private toObjectId(id: string, label: 'hotel' | 'room'): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid ${label} ID format.`);
    }
    return new Types.ObjectId(id);
  }

  /**
   * Ensures a Hotel exists and verifies that the logged-in moderator is
   * assigned to this exact hotel (Section 4 & 6.1 Ownership Rule).
   */
  private async getHotelAndVerifyModerator(
    hotelId: string,
    moderatorId: string,
  ): Promise<HotelDocument> {
    if (!Types.ObjectId.isValid(hotelId)) {
      throw new BadRequestException('Invalid hotel ID format.');
    }
    const hotel = await this.hotelModel.findById(hotelId);
    if (!hotel) {
      throw new NotFoundException('Hotel not found.');
    }
    // Section 6.1: only the moderator assigned to this hotel may manage it.
    // A hotel with no assigned moderator cannot be managed by any moderator.
    if (!hotel.moderatorId || hotel.moderatorId.toString() !== moderatorId) {
      throw new ForbiddenException(
        'You are only allowed to manage your assigned hotel.',
      );
    }
    return hotel;
  }

  /**
   * GEN-12 Validation: Ensures cityId and countryCode match the official seeded dataset
   */
  private async validateCityAndCountry(cityId: string, countryCode: string) {
    const normalizedCity = cityId.toLowerCase().trim();
    const normalizedCountry = countryCode.toUpperCase().trim();

    // Check the seeded 'cities' collection in MongoDB
    const citiesCollection = this.hotelModel.db.collection('cities');
    const cityDoc = await citiesCollection.findOne({
      city_id: normalizedCity,
      country_code: normalizedCountry,
    });

    // Fallback to the 8 official reference rows from Mock Data (2).xlsx (Cities.csv)
    // in case the reference seed script has not been run yet
    const officialPairs: Record<string, string> = {
      cairo: 'EG',
      dubai: 'AE',
      london: 'GB',
      new_york: 'US',
      paris: 'FR',
      tokyo: 'JP',
      riyadh: 'SA',
      frankfurt: 'DE',
    };

    if (!cityDoc && officialPairs[normalizedCity] !== normalizedCountry) {
      throw new BadRequestException(
        `Invalid cityId "${normalizedCity}" or countryCode "${normalizedCountry}". Must match official reference dataset (GEN-12).`,
      );
    }
  }

  /** A room of the hotel, or 404 (malformed ids are 400). */
  private async getRoomOfHotel(
    hotelId: string,
    roomId: string,
    session?: ClientSession,
  ): Promise<RoomDocument> {
    const room = await this.roomModel
      .findOne({
        _id: this.toObjectId(roomId, 'room'),
        hotelId: new Types.ObjectId(hotelId),
      })
      .session(session ?? null);
    if (!room) {
      throw new NotFoundException('Room not found in this hotel.');
    }
    return room;
  }

  // ============================================================================
  // HTL-01 & HTL-02: HOTEL PROFILE CRUD
  // ============================================================================

  /**
   * POST /api/hotels (HTL-01 - Admin creates a hotel profile)
   */
  async createHotel(dto: CreateHotelDto): Promise<HotelDocument> {
    await this.validateCityAndCountry(dto.cityId, dto.countryCode);
    const created = new this.hotelModel({
      ...dto,
      cityId: dto.cityId.toLowerCase().trim(),
      countryCode: dto.countryCode.toUpperCase().trim(),
    });
    return created.save();
  }

  /**
   * PATCH /api/hotels/:id (HTL-01 - Assigned Hotel Moderator edits their hotel profile)
   */
  async updateHotel(
    hotelId: string,
    dto: UpdateHotelDto,
    moderatorId: string,
  ): Promise<HotelDocument> {
    const hotel = await this.getHotelAndVerifyModerator(hotelId, moderatorId);

    // GEN-12: re-validate the pair whenever either side changes, using the
    // hotel's current value for the side that is not being updated
    if (dto.cityId !== undefined || dto.countryCode !== undefined) {
      await this.validateCityAndCountry(
        dto.cityId ?? hotel.cityId,
        dto.countryCode ?? hotel.countryCode,
      );
    }

    const updatePayload: Record<string, unknown> = { ...dto };
    if (dto.cityId) updatePayload.cityId = dto.cityId.toLowerCase().trim();
    if (dto.countryCode)
      updatePayload.countryCode = dto.countryCode.toUpperCase().trim();

    const updated = await this.hotelModel.findByIdAndUpdate(
      hotelId,
      { $set: updatePayload },
      { new: true, runValidators: true },
    );
    return updated!;
  }

  /**
   * GET /api/hotels/:id (HTL-02 - Public hotel details + optional available
   * rooms when dates are provided). A deactivated hotel is hidden (ACC-15).
   */
  async getHotelDetails(
    hotelId: string,
    checkIn?: string,
    checkOut?: string,
    roomPage = 1,
  ): Promise<HotelDetails> {
    if ((checkIn === undefined) !== (checkOut === undefined)) {
      throw new BadRequestException(
        'Provide both checkIn and checkOut, or neither.',
      );
    }
    const hotel = await this.hotelModel
      .findById(this.toObjectId(hotelId, 'hotel'))
      .lean();
    if (!hotel || !hotel.isActive) {
      throw new NotFoundException('Hotel not found.');
    }

    const rooms =
      checkIn !== undefined && checkOut !== undefined
        ? paginateList(
            await this.getAvailableRoomsForHotel(hotelId, checkIn, checkOut),
            roomPage,
          )
        : undefined;

    return {
      ...publicHotel(hotel),
      currency: PLATFORM_CURRENCY,
      ...(rooms && {
        availableRooms: rooms.items,
        availableRoomsPagination: rooms.meta,
      }),
    };
  }

  /**
   * GET /api/hotels/mine (HTL-01, HTL-03 to HTL-06, HTL-09, HTL-10): the
   * hotel assigned to this moderator with every room (active or not) and the
   * room's bookable and blocked ranges that have not ended yet, so the
   * moderator dashboard can manage them.
   */
  async getModeratorHotel(moderatorId: string): Promise<ModeratorHotel> {
    const hotel = await this.hotelModel
      .findOne({ moderatorId: new Types.ObjectId(moderatorId) })
      .lean();
    if (!hotel) {
      throw new NotFoundException('No hotel is assigned to your account.');
    }

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const [rooms, ranges] = await Promise.all([
      this.roomModel
        .find({ hotelId: hotel._id })
        .sort({ roomNumber: 1 })
        .lean(),
      this.availabilityModel
        .find({ hotelId: hotel._id, endDate: { $gt: today } })
        .sort({ startDate: 1 })
        .lean(),
    ]);

    return {
      ...publicHotel(hotel),
      currency: PLATFORM_CURRENCY,
      rooms: rooms.map((room) => ({
        _id: room._id,
        roomNumber: room.roomNumber,
        type: room.type,
        beds: room.beds,
        maxOccupancy: room.maxOccupancy,
        pricePerNight: room.pricePerNight,
        isActive: room.isActive,
        hasBeenReserved: room.hasBeenReserved,
        ranges: ranges
          .filter((range) => range.roomId.toString() === room._id.toString())
          .map((range) => ({
            _id: range._id,
            type: range.type,
            startDate: range.startDate,
            endDate: range.endDate,
            reason: range.reason ?? null,
          })),
      })),
    };
  }

  // ============================================================================
  // HTL-03, HTL-05, HTL-06: ROOM MANAGEMENT
  // ============================================================================

  /**
   * POST /api/hotels/:id/rooms (HTL-03 - Add a room with unique roomNumber per hotel)
   */
  async addRoom(
    hotelId: string,
    dto: CreateRoomDto,
    moderatorId: string,
  ): Promise<RoomDocument> {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);
    const roomNumber = dto.roomNumber.trim();
    const duplicate = () =>
      new ConflictException(
        `Room "${roomNumber}" already exists in this hotel (HTL-03).`,
      );

    const existing = await this.roomModel.findOne({
      hotelId: new Types.ObjectId(hotelId),
      roomNumber,
    });
    if (existing) throw duplicate();

    try {
      const room = new this.roomModel({
        ...dto,
        roomNumber,
        hotelId: new Types.ObjectId(hotelId),
      });
      return await room.save();
    } catch (error) {
      // The unique index decides between two requests at the same moment.
      if ((error as { code?: number }).code === 11000) throw duplicate();
      throw error;
    }
  }

  /**
   * PATCH /api/hotels/:id/rooms/:roomId (HTL-05 & HTL-06 - Edit room or
   * deactivate). Runs under the room's lock, so a hold cannot slip in
   * between the reservation check and the deactivation.
   */
  async updateRoom(
    hotelId: string,
    roomId: string,
    dto: UpdateRoomDto,
    moderatorId: string,
  ): Promise<RoomDocument> {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);
    const { _id } = await this.getRoomOfHotel(hotelId, roomId);

    return this.roomAvailability.withRoomLocks([_id], async (session) => {
      const room = await this.getRoomOfHotel(hotelId, roomId, session);

      // HTL-06: Deactivation is rejected if it overlaps any Confirmed or
      // Pending Payment reservation (from today on).
      if (dto.isActive === false && room.isActive === true) {
        const active = await this.roomAvailability.overlappingReservations(
          [room._id],
          this.today(),
          new Date('2099-12-31T00:00:00.000Z'),
          { session },
        );
        if (active.length > 0) {
          throw new ConflictException(
            'Cannot deactivate room while it has active Confirmed or Pending Payment reservations (HTL-06).',
          );
        }
      }

      // Only the fields that were sent: the DTO instance also carries the
      // unsent ones as undefined, which would clear required fields.
      for (const [key, value] of Object.entries(dto)) {
        if (value !== undefined) room.set(key, value);
      }
      return room.save({ session });
    });
  }

  /**
   * DELETE /api/hotels/:id/rooms/:roomId (HTL-06 - Delete only if NEVER reserved)
   */
  async deleteRoom(hotelId: string, roomId: string, moderatorId: string) {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);
    const { _id } = await this.getRoomOfHotel(hotelId, roomId);

    await this.roomAvailability.withRoomLocks([_id], async (session) => {
      const room = await this.getRoomOfHotel(hotelId, roomId, session);

      // Check both the flag and the hotelbookings collection for any
      // historical reservation.
      const anyReservation = await this.hotelModel.db
        .collection('hotelbookings')
        .findOne({ 'rooms.roomId': room._id }, { session });

      if (room.hasBeenReserved || anyReservation) {
        throw new ConflictException(
          'Deletion is only allowed for rooms that have never been reserved. Deactivate the room instead (HTL-06).',
        );
      }

      await this.availabilityModel.deleteMany(
        { roomId: room._id },
        { session },
      );
      await room.deleteOne({ session });
    });
    return { message: 'Room deleted successfully.' };
  }

  // ============================================================================
  // HTL-04, HTL-05, HTL-06, HTL-08: ROOM AVAILABILITY & BLOCKING
  // ============================================================================

  /**
   * POST /api/hotels/:id/rooms/:roomId/availability (HTL-04 - Define
   * non-overlapping bookable ranges). Adjacent ranges are allowed.
   */
  async addRoomAvailability(
    hotelId: string,
    roomId: string,
    dto: CreateRoomAvailabilityDto,
    moderatorId: string,
  ): Promise<RoomAvailabilityDocument> {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);
    const { _id } = await this.getRoomOfHotel(hotelId, roomId);
    const { checkIn: startDate, checkOut: endDate } = this.validateDateRange(
      dto.startDate,
      dto.endDate,
      false,
    );

    // Under the room's lock: two overlapping ranges added at the same moment
    // cannot both pass the overlap check.
    return this.roomAvailability.withRoomLocks([_id], async (session) => {
      const overlapping = await this.availabilityModel
        .findOne({
          roomId: _id,
          type: AvailabilityRangeType.BOOKABLE,
          startDate: { $lt: endDate },
          endDate: { $gt: startDate },
        })
        .session(session);

      if (overlapping) {
        throw new ConflictException(
          'Bookable date range overlaps with an existing availability range for this room (HTL-04).',
        );
      }

      const [created] = await this.availabilityModel.create(
        [
          {
            hotelId: new Types.ObjectId(hotelId),
            roomId: _id,
            type: AvailabilityRangeType.BOOKABLE,
            startDate,
            endDate,
          },
        ],
        { session },
      );
      return created;
    });
  }

  /**
   * PATCH /api/hotels/:id/rooms/:roomId/availability (HTL-05 & HTL-06 -
   * Block dates or update availability). Runs under the room's lock and in
   * ONE transaction: a hold cannot slip in between the reservation check and
   * the change, and a failed replacement keeps the old ranges.
   */
  async updateRoomAvailability(
    hotelId: string,
    roomId: string,
    dto: UpdateRoomAvailabilityDto,
    moderatorId: string,
  ) {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);
    const { _id } = await this.getRoomOfHotel(hotelId, roomId);
    const { checkIn: startDate, checkOut: endDate } = this.validateDateRange(
      dto.startDate,
      dto.endDate,
      false,
    );

    return this.roomAvailability.withRoomLocks([_id], async (session) => {
      if (dto.type === AvailabilityRangeType.BLOCKED) {
        // HTL-06: Blocking is rejected if it overlaps any Confirmed or
        // Pending Payment reservation.
        const conflicts = await this.roomAvailability.overlappingReservations(
          [_id],
          startDate,
          endDate,
          { session },
        );
        if (conflicts.length > 0) {
          throw new ConflictException(
            'Cannot block date range because it overlaps a Confirmed or Pending Payment reservation (HTL-06).',
          );
        }

        const [blocked] = await this.availabilityModel.create(
          [
            {
              hotelId: new Types.ObjectId(hotelId),
              roomId: _id,
              type: AvailabilityRangeType.BLOCKED,
              startDate,
              endDate,
              reason: dto.reason,
            },
          ],
          { session },
        );
        return blocked;
      }

      // HTL-05: the new range replaces only the BOOKABLE ranges it
      // overlaps; the room's other ranges (HTL-04 allows several) are kept.
      const replacedRanges = await this.availabilityModel
        .find({
          roomId: _id,
          type: AvailabilityRangeType.BOOKABLE,
          startDate: { $lt: endDate },
          endDate: { $gt: startDate },
        })
        .session(session)
        .lean();

      // Keep every night covered for confirmed stays and unexpired holds.
      const remaining = await this.availabilityModel
        .find({
          roomId: _id,
          type: AvailabilityRangeType.BOOKABLE,
          _id: { $nin: replacedRanges.map((range) => range._id) },
        })
        .session(session)
        .lean();
      const after = [...remaining, { startDate, endDate }];
      for (const range of replacedRanges) {
        const reservations =
          await this.roomAvailability.overlappingReservations(
            [_id],
            range.startDate,
            range.endDate,
            { session },
          );
        for (const booking of reservations) {
          if (!coversStay(after, booking.checkInDate, booking.checkOutDate)) {
            throw new ConflictException(
              'The new dates must cover every night of confirmed reservations and active payment holds.',
            );
          }
        }
      }

      if (replacedRanges.length > 0) {
        await this.availabilityModel.deleteMany(
          { _id: { $in: replacedRanges.map((range) => range._id) } },
          { session },
        );
      }

      const [created] = await this.availabilityModel.create(
        [
          {
            hotelId: new Types.ObjectId(hotelId),
            roomId: _id,
            type: AvailabilityRangeType.BOOKABLE,
            startDate,
            endDate,
          },
        ],
        { session },
      );
      return created;
    });
  }

  /**
   * DELETE /api/hotels/:id/rooms/:roomId/availability/:rangeId (HTL-06 -
   * Lift a block). Only BLOCKED ranges: bookable dates are changed with
   * PATCH, which protects the nights of confirmed stays and active holds.
   */
  async unblockRoomDates(
    hotelId: string,
    roomId: string,
    rangeId: string,
    moderatorId: string,
  ) {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);
    const { _id } = await this.getRoomOfHotel(hotelId, roomId);
    if (!Types.ObjectId.isValid(rangeId)) {
      throw new BadRequestException('Invalid date range id.');
    }

    await this.roomAvailability.withRoomLocks([_id], async (session) => {
      const { deletedCount } = await this.availabilityModel.deleteOne(
        {
          _id: new Types.ObjectId(rangeId),
          roomId: _id,
          type: AvailabilityRangeType.BLOCKED,
        },
        { session },
      );
      if (deletedCount === 0) {
        throw new NotFoundException(
          'These blocked dates no longer exist (HTL-06).',
        );
      }
    });
    return { message: 'Dates unblocked.' };
  }

  /**
   * GET /api/hotels/:id/availability (HTL-08 - View each room's status as
   * Available, Booked with ref, or Blocked). Past dates included: a room
   * occupied by a Completed stay shows as Booked with its reference.
   */
  async getHotelAvailabilityCalendar(
    hotelId: string,
    startDateStr: string,
    endDateStr: string,
    moderatorId: string,
  ) {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);
    const { checkIn: startDate, checkOut: endDate } = this.validateDateRange(
      startDateStr,
      endDateStr,
      false,
    );

    const rooms = await this.roomModel
      .find({ hotelId: new Types.ObjectId(hotelId) })
      .sort({ roomNumber: 1 })
      .lean();
    const roomIds = rooms.map((room) => room._id);

    const [reservations, ranges] = await Promise.all([
      this.roomAvailability.overlappingReservations(
        roomIds,
        startDate,
        endDate,
        { completed: true },
      ),
      this.availabilityModel
        .find({
          roomId: { $in: roomIds },
          startDate: { $lt: endDate },
          endDate: { $gt: startDate },
        })
        .lean(),
    ]);

    return rooms.map((room): RoomCalendarEntry => {
      const id = room._id.toString();
      const bookings = reservations.filter((booking) =>
        booking.rooms.some((r) => r.roomId.toString() === id),
      );
      const own = ranges.filter((range) => range.roomId.toString() === id);
      const blockedRanges = own.filter(
        (range) => range.type === AvailabilityRangeType.BLOCKED,
      );
      const bookable = own.filter(
        (range) => range.type === AvailabilityRangeType.BOOKABLE,
      );

      let status: RoomCalendarEntry['status'] = 'Available';
      if (bookings.length > 0) {
        status = 'Booked';
      } else if (
        blockedRanges.length > 0 ||
        !coversStay(bookable, startDate, endDate) ||
        !room.isActive
      ) {
        status = 'Blocked';
      }

      return {
        roomId: room._id,
        roomNumber: room.roomNumber,
        type: room.type,
        isActive: room.isActive,
        status,
        reservationReferences: bookings.map(
          (b) => b.bookingReference || b._id.toString(),
        ),
        blockedRanges,
      };
    });
  }

  // ============================================================================
  // HTL-09 & HTL-10: HOTEL POLICIES (Check-In/Out & Cancellation Tiers)
  // ============================================================================

  /**
   * PUT /api/hotels/:id/policies (HTL-09, HTL-10)
   */
  async updatePolicies(
    hotelId: string,
    dto: UpdateHotelPolicyDto,
    moderatorId: string,
  ): Promise<HotelDocument> {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);

    // HTL-10: Ensure each tier has a unique daysBeforeCheckIn threshold
    const thresholds = dto.cancellationTiers.map((t) => t.daysBeforeCheckIn);
    const uniqueThresholds = new Set(thresholds);
    if (uniqueThresholds.size !== thresholds.length) {
      throw new BadRequestException(
        'Each cancellation tier must have a unique daysBeforeCheckIn threshold (HTL-10).',
      );
    }

    // Sort descending by daysBeforeCheckIn so refund selection is fast and deterministic
    const sortedTiers = [...dto.cancellationTiers].sort(
      (a, b) => b.daysBeforeCheckIn - a.daysBeforeCheckIn,
    );

    const updated = await this.hotelModel.findByIdAndUpdate(
      hotelId,
      {
        $set: {
          policy: {
            checkInTime: dto.checkInTime,
            checkOutTime: dto.checkOutTime,
            cancellationTiers: sortedTiers,
            updatedAt: new Date(),
          },
        },
      },
      { new: true, runValidators: true },
    );

    return updated!;
  }

  // ============================================================================
  // HTL-15, HTL-11, HTL-12: AVAILABLE ROOMS & HOTEL SEARCH ENGINE
  // ============================================================================

  /**
   * GET /api/hotels/:id/rooms/available (HTL-15)
   * All active rooms of an active hotel that are free for the whole stay,
   * cheapest first, with the total stay price.
   */
  async getAvailableRoomsForHotel(
    hotelId: string,
    checkInStr: string,
    checkOutStr: string,
  ): Promise<AvailableRoom[]> {
    const { checkIn, checkOut, nights } = this.validateDateRange(
      checkInStr,
      checkOutStr,
      true,
    );

    const hotel = await this.hotelModel
      .findById(this.toObjectId(hotelId, 'hotel'))
      .lean();
    if (!hotel || !hotel.isActive) {
      throw new NotFoundException('Active hotel not found.');
    }

    const free = await this.freeRoomsByHotel([hotel._id], checkIn, checkOut);
    return (free.get(hotel._id.toString()) ?? []).map((room) => ({
      ...room,
      nights,
      totalStayPrice: Number((room.pricePerNight * nights).toFixed(2)),
      currency: PLATFORM_CURRENCY,
    }));
  }

  /**
   * GET /api/hotels/search (HTL-11, HTL-12, GEN-05)
   * Reused by Yassin's Itinerary Hotel Search (ITN-09 / ITN-25)!
   */
  async searchHotels(query: SearchHotelsQueryDto) {
    const { checkIn, checkOut, nights } = this.validateDateRange(
      query.checkIn,
      query.checkOut,
      true,
    );
    if (!query.cityId && !query.countryCode) {
      throw new BadRequestException(
        'Search by city (cityId) or by country (countryCode) (HTL-11).',
      );
    }
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new BadRequestException(
        'minPrice cannot be greater than maxPrice.',
      );
    }
    const roomsRequested = query.rooms ?? 1;
    const guestsRequested = query.guests;

    // 1. Filter active hotels by cityId / countryCode and optional minRating (HTL-11, HTL-12)
    const hotelFilter: Record<string, unknown> = { isActive: true };
    if (query.cityId) {
      hotelFilter.cityId = query.cityId.toLowerCase().trim();
    }
    if (query.countryCode) {
      hotelFilter.countryCode = query.countryCode.toUpperCase().trim();
    }
    if (query.minRating !== undefined) {
      // HTL-12: Unrated hotels (averageRating == null or ratingsCount == 0) are excluded when minRating is set
      hotelFilter.averageRating = { $gte: query.minRating };
      hotelFilter.ratingsCount = { $gt: 0 };
    }

    const candidateHotels = await this.hotelModel.find(hotelFilter).lean();
    // All free rooms of all candidate hotels in a few queries (not per room).
    const freeByHotel = await this.freeRoomsByHotel(
      candidateHotels.map((hotel) => hotel._id),
      checkIn,
      checkOut,
    );

    const matchingHotels: Array<
      ReturnType<typeof publicHotel<Hotel>> & {
        _id: Types.ObjectId;
        averageRating: number | null;
        cheapestRoomPricePerNight: number;
        currency: typeof PLATFORM_CURRENCY;
        availableRoomCount: number;
        nights: number;
      }
    > = [];

    for (const hotel of candidateHotels) {
      const freeRooms = freeByHotel.get(hotel._id.toString()) ?? [];

      // HTL-11: at least `roomsRequested` free rooms whose combined maximum
      // occupancy covers the guests. HTL-12: the price is that of the
      // cheapest room that can be part of such a booking.
      const cheapestRoomPricePerNight = cheapestQualifyingPrice(
        freeRooms,
        roomsRequested,
        guestsRequested,
      );
      if (cheapestRoomPricePerNight === null) continue;

      if (
        query.minPrice !== undefined &&
        cheapestRoomPricePerNight < query.minPrice
      ) {
        continue;
      }
      if (
        query.maxPrice !== undefined &&
        cheapestRoomPricePerNight > query.maxPrice
      ) {
        continue;
      }

      matchingHotels.push({
        ...publicHotel(hotel),
        averageRating: hotel.averageRating,
        cheapestRoomPricePerNight,
        currency: PLATFORM_CURRENCY,
        availableRoomCount: freeRooms.length,
        nights,
      });
    }

    // 2. Sort results by cheapest qualifying room price or by rating (HTL-12)
    const direction = query.sortOrder === 'desc' ? -1 : 1;
    if (query.sortBy === 'price') {
      matchingHotels.sort(
        (a, b) =>
          (a.cheapestRoomPricePerNight - b.cheapestRoomPricePerNight) *
          direction,
      );
    } else if (query.sortBy === 'rating') {
      matchingHotels.sort(
        (a, b) => ((a.averageRating ?? 0) - (b.averageRating ?? 0)) * direction,
      );
    }

    // 3. Paginate with page size 10 (GEN-05)
    const pageSize = 10;
    const page = query.page ?? 1;
    const totalItems = matchingHotels.length;
    const totalPages = Math.ceil(totalItems / pageSize);
    const items = matchingHotels.slice((page - 1) * pageSize, page * pageSize);

    return {
      items,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages,
      },
    };
  }

  /**
   * The active rooms of the given hotels that are free for the stay, per
   * hotel, cheapest first (one shared availability check, HTL-11/15/18).
   */
  private async freeRoomsByHotel(
    hotelIds: Types.ObjectId[],
    checkIn: Date,
    checkOut: Date,
  ): Promise<Map<string, FreeRoom[]>> {
    const rooms = await this.roomModel
      .find({ hotelId: { $in: hotelIds }, isActive: true })
      .sort({ pricePerNight: 1, roomNumber: 1 })
      .lean();
    const free = await this.roomAvailability.freeRoomIds(
      rooms.map((room) => room._id),
      checkIn,
      checkOut,
    );

    const byHotel = new Map<string, FreeRoom[]>();
    for (const room of rooms) {
      if (!free.has(room._id.toString())) continue;
      const key = room.hotelId.toString();
      byHotel.set(key, [
        ...(byHotel.get(key) ?? []),
        {
          roomId: room._id,
          roomNumber: room.roomNumber,
          type: room.type,
          beds: room.beds,
          maxOccupancy: room.maxOccupancy,
          pricePerNight: room.pricePerNight,
        },
      ]);
    }
    return byHotel;
  }

  private today(): Date {
    const now = new Date();
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
  }
}
