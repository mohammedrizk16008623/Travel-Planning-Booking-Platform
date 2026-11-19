import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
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

type HotelBookingRecord = {
  _id: Types.ObjectId;
  bookingReference?: string;
  status: string;
  checkInDate: Date;
  checkOutDate: Date;
  holdExpiresAt?: Date;
  rooms: { roomId: Types.ObjectId }[];
};

type AvailableRoom = {
  roomId: Types.ObjectId;
  roomNumber: string;
  type: RoomType;
  beds: number;
  maxOccupancy: number;
  pricePerNight: number;
  nights: number;
  totalStayPrice: number;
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
  ) {}

  // ============================================================================
  // HELPER METHODS (Date Normalization & Moderator Ownership Verification)
  // ============================================================================

  /**
   * Normalizes a date string (YYYY-MM-DD) to UTC Midnight (00:00:00.000Z)
   * so date comparisons across time zones are 100% consistent.
   */
  private toUtcMidnight(dateStr: string): Date {
    const d = new Date(dateStr);
    return new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
    );
  }

  /**
   * Validates that checkOut > checkIn and optionally that checkIn is not in the past (HTL-11)
   */
  private validateDateRange(
    checkInStr: string,
    checkOutStr: string,
    disallowPast = true,
  ) {
    const checkIn = this.toUtcMidnight(checkInStr);
    const checkOut = this.toUtcMidnight(checkOutStr);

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

  /**
   * Checks if a room has any active reservation overlapping [startDate, endDate].
   * Queries Alaa's 'hotelbookings' collection directly via Mongoose connection
   * so your code works even before Alaa finishes her module!
   */
  private async findOverlappingReservations(
    roomId: Types.ObjectId,
    startDate: Date,
    endDate: Date,
    includePendingHolds = true,
  ) {
    const now = new Date();
    const statusFilter: any[] = [{ status: 'Confirmed' }];
    if (includePendingHolds) {
      statusFilter.push({
        status: 'Pending Payment',
        holdExpiresAt: { $gt: now },
      });
    }

    const bookingsCollection =
      this.hotelModel.db.collection<HotelBookingRecord>('hotelbookings');
    return bookingsCollection
      .find({
        'rooms.roomId': roomId,
        checkInDate: { $lt: endDate },
        checkOutDate: { $gt: startDate },
        $or: statusFilter,
      })
      .toArray();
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
   * GET /api/hotels/:id (HTL-02 - Public hotel details + optional available rooms when dates provided)
   */
  async getHotelDetails(hotelId: string, checkIn?: string, checkOut?: string) {
    if (!Types.ObjectId.isValid(hotelId)) {
      throw new BadRequestException('Invalid hotel ID.');
    }
    const hotel = await this.hotelModel.findById(hotelId).lean();
    if (!hotel) {
      throw new NotFoundException('Hotel not found.');
    }

    let availableRooms: AvailableRoom[] | undefined = undefined;
    if (checkIn && checkOut) {
      availableRooms = await this.getAvailableRoomsForHotel(
        hotelId,
        checkIn,
        checkOut,
      );
    }

    return {
      ...hotel,
      ...(availableRooms !== undefined ? { availableRooms } : {}),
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

    const existing = await this.roomModel.findOne({
      hotelId: new Types.ObjectId(hotelId),
      roomNumber: dto.roomNumber.trim(),
    });
    if (existing) {
      throw new ConflictException(
        `Room "${dto.roomNumber}" already exists in this hotel (HTL-03).`,
      );
    }

    const room = new this.roomModel({
      ...dto,
      roomNumber: dto.roomNumber.trim(),
      hotelId: new Types.ObjectId(hotelId),
    });
    return room.save();
  }

  /**
   * PATCH /api/hotels/:id/rooms/:roomId (HTL-05 & HTL-06 - Edit room or deactivate)
   */
  async updateRoom(
    hotelId: string,
    roomId: string,
    dto: UpdateRoomDto,
    moderatorId: string,
  ): Promise<RoomDocument> {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);

    const room = await this.roomModel.findOne({
      _id: this.toObjectId(roomId, 'room'),
      hotelId: new Types.ObjectId(hotelId),
    });
    if (!room) {
      throw new NotFoundException('Room not found in this hotel.');
    }

    // HTL-06: Deactivation is rejected if it overlaps any Confirmed or Pending Payment reservation
    if (dto.isActive === false && room.isActive === true) {
      const today = new Date();
      const farFuture = new Date('2099-12-31T00:00:00.000Z');
      const activeBookings = await this.findOverlappingReservations(
        room._id,
        today,
        farFuture,
        true,
      );
      if (activeBookings.length > 0) {
        throw new ConflictException(
          'Cannot deactivate room while it has active Confirmed or Pending Payment reservations (HTL-06).',
        );
      }
    }

    Object.assign(room, dto);
    return room.save();
  }

  /**
   * DELETE /api/hotels/:id/rooms/:roomId (HTL-06 - Delete only if NEVER reserved)
   */
  async deleteRoom(hotelId: string, roomId: string, moderatorId: string) {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);

    const room = await this.roomModel.findOne({
      _id: this.toObjectId(roomId, 'room'),
      hotelId: new Types.ObjectId(hotelId),
    });
    if (!room) {
      throw new NotFoundException('Room not found in this hotel.');
    }

    // Check both the flag and the hotelbookings collection for any historical reservation
    const bookingsCollection = this.hotelModel.db.collection('hotelbookings');
    const anyReservation = await bookingsCollection.findOne({
      'rooms.roomId': room._id,
    });

    if (room.hasBeenReserved || anyReservation) {
      throw new ConflictException(
        'Deletion is only allowed for rooms that have never been reserved. Deactivate the room instead (HTL-06).',
      );
    }

    await this.availabilityModel.deleteMany({ roomId: room._id });
    await room.deleteOne();
    return { message: 'Room deleted successfully.' };
  }

  // ============================================================================
  // HTL-04, HTL-05, HTL-06, HTL-08: ROOM AVAILABILITY & BLOCKING
  // ============================================================================

  /**
   * POST /api/hotels/:id/rooms/:roomId/availability (HTL-04 - Define non-overlapping bookable ranges)
   */
  async addRoomAvailability(
    hotelId: string,
    roomId: string,
    dto: CreateRoomAvailabilityDto,
    moderatorId: string,
  ): Promise<RoomAvailabilityDocument> {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);

    const room = await this.roomModel.findOne({
      _id: this.toObjectId(roomId, 'room'),
      hotelId: new Types.ObjectId(hotelId),
    });
    if (!room) {
      throw new NotFoundException('Room not found in this hotel.');
    }

    const { checkIn: startDate, checkOut: endDate } = this.validateDateRange(
      dto.startDate,
      dto.endDate,
      false,
    );

    // HTL-04: Must not overlap an existing BOOKABLE range for this room
    const overlapping = await this.availabilityModel.findOne({
      roomId: room._id,
      type: AvailabilityRangeType.BOOKABLE,
      startDate: { $lt: endDate },
      endDate: { $gt: startDate },
    });

    if (overlapping) {
      throw new ConflictException(
        'Bookable date range overlaps with an existing availability range for this room (HTL-04).',
      );
    }

    return this.availabilityModel.create({
      hotelId: new Types.ObjectId(hotelId),
      roomId: room._id,
      type: AvailabilityRangeType.BOOKABLE,
      startDate,
      endDate,
    });
  }

  /**
   * PATCH /api/hotels/:id/rooms/:roomId/availability (HTL-05 & HTL-06 - Block dates or update availability)
   */
  async updateRoomAvailability(
    hotelId: string,
    roomId: string,
    dto: UpdateRoomAvailabilityDto,
    moderatorId: string,
  ) {
    await this.getHotelAndVerifyModerator(hotelId, moderatorId);

    const room = await this.roomModel.findOne({
      _id: this.toObjectId(roomId, 'room'),
      hotelId: new Types.ObjectId(hotelId),
    });
    if (!room) {
      throw new NotFoundException('Room not found in this hotel.');
    }

    const { checkIn: startDate, checkOut: endDate } = this.validateDateRange(
      dto.startDate,
      dto.endDate,
      false,
    );

    if (dto.type === AvailabilityRangeType.BLOCKED) {
      // HTL-06: Blocking is rejected if it overlaps any Confirmed or Pending Payment reservation
      const conflicts = await this.findOverlappingReservations(
        room._id,
        startDate,
        endDate,
        true,
      );
      if (conflicts.length > 0) {
        throw new ConflictException(
          'Cannot block date range because it overlaps a Confirmed or Pending Payment reservation (HTL-06).',
        );
      }

      return this.availabilityModel.create({
        hotelId: new Types.ObjectId(hotelId),
        roomId: room._id,
        type: AvailabilityRangeType.BLOCKED,
        startDate,
        endDate,
        reason: dto.reason,
      });
    }

    // HTL-05: the new range replaces only the BOOKABLE ranges it overlaps;
    // the room's other ranges (HTL-04 allows several) are kept as they are.
    const replacedRanges = await this.availabilityModel
      .find({
        roomId: room._id,
        type: AvailabilityRangeType.BOOKABLE,
        startDate: { $lt: endDate },
        endDate: { $gt: startDate },
      })
      .lean();

    // HTL-05: availability cannot be removed for dates with Confirmed
    // reservations, so every Confirmed booking inside a replaced range must
    // still fall entirely within the new range.
    for (const range of replacedRanges) {
      const confirmedBookings = await this.findOverlappingReservations(
        room._id,
        range.startDate,
        range.endDate,
        false, // only Confirmed
      );
      for (const booking of confirmedBookings) {
        const bStart = new Date(booking.checkInDate);
        const bEnd = new Date(booking.checkOutDate);
        if (bStart < startDate || bEnd > endDate) {
          throw new ConflictException(
            'Cannot update availability because existing Confirmed reservations fall outside the new bookable window (HTL-05).',
          );
        }
      }
    }

    if (replacedRanges.length > 0) {
      await this.availabilityModel.deleteMany({
        _id: { $in: replacedRanges.map((range) => range._id) },
      });
    }

    return this.availabilityModel.create({
      hotelId: new Types.ObjectId(hotelId),
      roomId: room._id,
      type: AvailabilityRangeType.BOOKABLE,
      startDate,
      endDate,
    });
  }

  /**
   * GET /api/hotels/:id/availability (HTL-08 - View each room's status as Available, Booked with ref, or Blocked)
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
      .lean();

    const results: RoomCalendarEntry[] = [];
    for (const room of rooms) {
      const overlappingBookings = await this.findOverlappingReservations(
        room._id,
        startDate,
        endDate,
        true,
      );

      const blockedRanges = await this.availabilityModel
        .find({
          roomId: room._id,
          type: AvailabilityRangeType.BLOCKED,
          startDate: { $lt: endDate },
          endDate: { $gt: startDate },
        })
        .lean();

      const bookableWindow = await this.availabilityModel
        .findOne({
          roomId: room._id,
          type: AvailabilityRangeType.BOOKABLE,
          startDate: { $lte: startDate },
          endDate: { $gte: endDate },
        })
        .lean();

      let status: 'Available' | 'Booked' | 'Blocked' = 'Available';
      let reservationReferences: string[] = [];

      if (overlappingBookings.length > 0) {
        status = 'Booked';
        reservationReferences = overlappingBookings.map(
          (b) => b.bookingReference || b._id.toString(),
        );
      } else if (
        blockedRanges.length > 0 ||
        !bookableWindow ||
        !room.isActive
      ) {
        status = 'Blocked';
      }

      results.push({
        roomId: room._id,
        roomNumber: room.roomNumber,
        type: room.type,
        isActive: room.isActive,
        status,
        reservationReferences,
        blockedRanges,
      });
    }

    return results;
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
   * Returns all active rooms in the hotel that are completely free for [checkIn, checkOut].
   */
  async getAvailableRoomsForHotel(
    hotelId: string,
    checkInStr: string,
    checkOutStr: string,
  ) {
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

    const activeRooms = await this.roomModel
      .find({ hotelId: new Types.ObjectId(hotelId), isActive: true })
      .sort({ pricePerNight: 1 })
      .lean();

    const freeRooms: AvailableRoom[] = [];

    for (const room of activeRooms) {
      // 1. Must have a BOOKABLE window covering the entire stay [checkIn, checkOut]
      const isBookable = await this.availabilityModel.exists({
        roomId: room._id,
        type: AvailabilityRangeType.BOOKABLE,
        startDate: { $lte: checkIn },
        endDate: { $gte: checkOut },
      });
      if (!isBookable) continue;

      // 2. Must NOT have any BLOCKED range overlapping [checkIn, checkOut]
      const isBlocked = await this.availabilityModel.exists({
        roomId: room._id,
        type: AvailabilityRangeType.BLOCKED,
        startDate: { $lt: checkOut },
        endDate: { $gt: checkIn },
      });
      if (isBlocked) continue;

      // 3. Must NOT have any Confirmed or unexpired Pending Payment reservation overlapping [checkIn, checkOut]
      const conflicts = await this.findOverlappingReservations(
        room._id,
        checkIn,
        checkOut,
        true,
      );
      if (conflicts.length > 0) continue;

      freeRooms.push({
        roomId: room._id,
        roomNumber: room.roomNumber,
        type: room.type,
        beds: room.beds,
        maxOccupancy: room.maxOccupancy,
        pricePerNight: room.pricePerNight,
        nights,
        totalStayPrice: Number((room.pricePerNight * nights).toFixed(2)),
      });
    }

    return freeRooms;
  }

  /**
   * GET /api/hotels/search (HTL-11, HTL-12, GEN-05)
   * Reused by Yassin's Itinerary Hotel Search (ITN-09 / ITN-25)!
   */
  async searchHotels(query: SearchHotelsQueryDto) {
    const { nights } = this.validateDateRange(
      query.checkIn,
      query.checkOut,
      true,
    );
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
    const matchingHotels: Array<
      Hotel & {
        cheapestRoomPricePerNight: number;
        availableRoomCount: number;
        nights: number;
      }
    > = [];

    for (const hotel of candidateHotels) {
      const freeRooms = await this.getAvailableRoomsForHotel(
        hotel._id.toString(),
        query.checkIn,
        query.checkOut,
      );

      // HTL-11: Must have at least `roomsRequested` free rooms
      if (freeRooms.length < roomsRequested) continue;

      // HTL-11: `roomsRequested` of the free rooms must together hold
      // `guestsRequested`. Only that many rooms will be booked, so take the
      // largest ones; summing every free room would let e.g. two 2-person
      // rooms match a search for 1 room and 4 guests.
      const bestOccupancy = freeRooms
        .map((r) => r.maxOccupancy)
        .sort((a, b) => b - a)
        .slice(0, roomsRequested)
        .reduce((sum, occupancy) => sum + occupancy, 0);
      if (bestOccupancy < guestsRequested) continue;

      // HTL-12: Price of the cheapest qualifying room per night
      const cheapestRoomPricePerNight = freeRooms[0].pricePerNight; // freeRooms is already sorted ascending by pricePerNight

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
        ...hotel,
        cheapestRoomPricePerNight,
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
}
