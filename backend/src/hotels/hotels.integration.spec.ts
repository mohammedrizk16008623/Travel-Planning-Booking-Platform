import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';

import { HotelBookingsService } from '../hotel-bookings/hotel-bookings.service';
import {
  HotelBooking,
  HotelBookingSchema,
} from '../hotel-bookings/schemas/hotel-booking.schema';
import { cheapestQualifyingPrice, HotelsService } from './hotels.service';
import {
  coversStay,
  RoomAvailabilityService,
} from './room-availability.service';
import { Hotel, HotelSchema } from './schemas/hotel.schema';
import {
  AvailabilityRangeType,
  RoomAvailability,
  RoomAvailabilitySchema,
} from './schemas/room-availability.schema';
import { Room, RoomSchema, RoomType } from './schemas/room.schema';

/**
 * HTL-01..HTL-12, HTL-15 and the HTL-18 hold against a real in-memory
 * MongoDB replica set (moderator changes and holds run in transactions
 * under a shared per-room lock).
 */
describe('Hotels and room availability (MongoDB)', () => {
  let mongo: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let connection: Connection;
  let hotels: HotelsService;
  let holds: HotelBookingsService;
  let availabilityModel: Model<RoomAvailability>;

  const moderatorId = new Types.ObjectId().toString();
  const otherModeratorId = new Types.ObjectId().toString();
  const userId = new Types.ObjectId().toString();
  const col = (name: string) => connection.collection(name);

  /** A calendar date `n` days from today, as 'YYYY-MM-DD'. */
  const day = (n: number) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const date = (n: number) => new Date(`${day(n)}T00:00:00.000Z`);

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: Hotel.name, schema: HotelSchema },
          { name: Room.name, schema: RoomSchema },
          { name: RoomAvailability.name, schema: RoomAvailabilitySchema },
          { name: HotelBooking.name, schema: HotelBookingSchema },
        ]),
      ],
      providers: [HotelsService, RoomAvailabilityService, HotelBookingsService],
    }).compile();
    connection = moduleRef.get(getConnectionToken());
    hotels = moduleRef.get(HotelsService);
    holds = moduleRef.get(HotelBookingsService);
    availabilityModel = moduleRef.get(getModelToken(RoomAvailability.name));
    await Promise.all(
      Object.values(connection.models).map((m) => m.syncIndexes()),
    );
  });

  afterAll(async () => {
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    const names = await connection.db!.listCollections().toArray();
    await Promise.all(names.map(({ name }) => col(name).deleteMany({})));
    await col('cities').insertOne({
      city_id: 'cairo',
      name: 'Cairo',
      country_code: 'EG',
    });
  });

  // ---- fixtures ----------------------------------------------------------

  async function hotel(extra: Record<string, unknown> = {}) {
    const created = await hotels.createHotel({
      name: 'Nile View',
      address: 'Corniche',
      cityId: ' Cairo ',
      countryCode: 'eg',
      description: 'Nice',
      starClass: 4,
    });
    await col('hotels').updateOne(
      { _id: created._id },
      { $set: { moderatorId: new Types.ObjectId(moderatorId), ...extra } },
    );
    return created._id.toString();
  }

  async function room(
    hotelId: string,
    roomNumber: string,
    maxOccupancy = 2,
    pricePerNight = 100,
  ) {
    const created = await hotels.addRoom(
      hotelId,
      {
        roomNumber,
        type: RoomType.DOUBLE,
        beds: 1,
        maxOccupancy,
        pricePerNight,
      },
      moderatorId,
    );
    return created._id.toString();
  }

  const open = (hotelId: string, roomId: string, from: number, to: number) =>
    hotels.addRoomAvailability(
      hotelId,
      roomId,
      { startDate: day(from), endDate: day(to) },
      moderatorId,
    );

  async function booking(
    hotelId: string,
    roomId: string,
    from: number,
    to: number,
    status = 'Confirmed',
    extra: Record<string, unknown> = {},
  ) {
    const _id = new Types.ObjectId();
    await col('hotelbookings').insertOne({
      _id,
      userId: new Types.ObjectId(userId),
      hotelId: new Types.ObjectId(hotelId),
      rooms: [
        { roomId: new Types.ObjectId(roomId), adults: 1, childrenAges: [] },
      ],
      checkInDate: date(from),
      checkOutDate: date(to),
      status,
      ...extra,
    });
    return _id;
  }

  const hold = (hotelId: string, roomIds: string[], from: number, to: number) =>
    holds.createHold(userId, {
      hotelId,
      checkIn: day(from),
      checkOut: day(to),
      rooms: roomIds.map((roomId) => ({ roomId, adults: 1, childrenAges: [] })),
    });

  const search = (extra: Record<string, unknown> = {}) =>
    hotels.searchHotels({
      cityId: 'cairo',
      checkIn: day(20),
      checkOut: day(22),
      guests: 1,
      ...extra,
    });

  // ---- pure helpers ------------------------------------------------------

  describe('coversStay', () => {
    const r = (a: number, b: number) => ({
      startDate: date(a),
      endDate: date(b),
    });

    it.each([
      ['one range', [r(1, 30)], 5, 15, true],
      ['two adjacent ranges', [r(10, 30), r(1, 10)], 5, 15, true],
      ['a gap of one night', [r(1, 10), r(11, 30)], 5, 15, false],
      ['starts too late', [r(6, 30)], 5, 15, false],
      ['ends too early', [r(1, 14)], 5, 15, false],
      ['exactly the stay', [r(5, 15)], 5, 15, true],
      ['no ranges', [], 5, 15, false],
    ])('%s', (_label, ranges, from, to, expected) => {
      expect(coversStay(ranges, date(from), date(to))).toBe(expected);
    });
  });

  describe('cheapestQualifyingPrice (HTL-12)', () => {
    const rooms = [
      { maxOccupancy: 2, pricePerNight: 50 },
      { maxOccupancy: 4, pricePerNight: 200 },
      { maxOccupancy: 2, pricePerNight: 80 },
    ];
    it.each([
      [1, 4, 200], // only the 4-person room fits 4 guests
      [1, 2, 50],
      [2, 4, 50], // 50 + 200 or 50 + 80 hold 4
      [2, 7, null], // the two largest hold 6
      [4, 1, null], // fewer free rooms than requested
    ])('%i room(s), %i guests -> %p', (roomsRequested, guests, expected) => {
      expect(cheapestQualifyingPrice(rooms, roomsRequested, guests)).toBe(
        expected,
      );
    });
  });

  // ---- HTL-01 / HTL-02 ---------------------------------------------------

  describe('hotel profile (HTL-01, HTL-02, GEN-12)', () => {
    it('creates a hotel with normalised city and country', async () => {
      const id = await hotel();
      expect(
        await col('hotels').findOne({ _id: new Types.ObjectId(id) }),
      ).toMatchObject({ cityId: 'cairo', countryCode: 'EG', isActive: true });
    });

    it('rejects a city and country that do not match the reference data', async () => {
      await expect(
        hotels.createHotel({
          name: 'X',
          address: 'Y',
          cityId: 'cairo',
          countryCode: 'FR',
          description: 'Z',
          starClass: 3,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('only the assigned moderator edits the hotel', async () => {
      const id = await hotel();
      await expect(
        hotels.updateHotel(id, { name: 'Other' }, otherModeratorId),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const updated = await hotels.updateHotel(
        id,
        { name: 'Renamed' },
        moderatorId,
      );
      expect(updated.name).toBe('Renamed');
    });

    it('details: 404 for a missing hotel, no availableRooms without dates, no moderatorId', async () => {
      await expect(
        hotels.getHotelDetails(new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);

      const details = await hotels.getHotelDetails(await hotel());
      expect(details).not.toHaveProperty('availableRooms');
      expect(details).not.toHaveProperty('moderatorId');
    });

    it('details: a deactivated hotel is hidden (ACC-15)', async () => {
      const id = await hotel({ isActive: false });
      await expect(hotels.getHotelDetails(id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it.each([
      ['malformed dates', 'abc', 'xyz'],
      ['an impossible date', '2027-02-30', '2027-03-02'],
      ['a date with a time', `${day(5)}T10:00:00Z`, day(7)],
      ['only one date', day(5), undefined],
    ])('details: %s is 400, never 500', async (_label, checkIn, checkOut) => {
      const id = await hotel();
      await expect(
        hotels.getHotelDetails(id, checkIn, checkOut),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  // ---- HTL-03 / HTL-05 / HTL-06 rooms -----------------------------------

  describe('rooms (HTL-03, HTL-05, HTL-06)', () => {
    it('a room number is unique within the hotel, also for two requests at once', async () => {
      const id = await hotel();
      await room(id, '101');
      await expect(room(id, '101')).rejects.toBeInstanceOf(ConflictException);

      const results = await Promise.allSettled([
        room(id, '202'),
        room(id, '202'),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      const rejected = results.find((r) => r.status === 'rejected');
      expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
    });

    it('deactivating a room with a Confirmed or held reservation is rejected', async () => {
      const id = await hotel();
      const r1 = await room(id, '101');
      await booking(id, r1, 5, 7);
      await expect(
        hotels.updateRoom(id, r1, { isActive: false }, moderatorId),
      ).rejects.toBeInstanceOf(ConflictException);

      const r2 = await room(id, '102');
      await booking(id, r2, 5, 7, 'Pending Payment', {
        holdExpiresAt: new Date(Date.now() + 60_000),
      });
      await expect(
        hotels.updateRoom(id, r2, { isActive: false }, moderatorId),
      ).rejects.toBeInstanceOf(ConflictException);

      const r3 = await room(id, '103');
      const updated = await hotels.updateRoom(
        id,
        r3,
        { isActive: false, pricePerNight: 120 },
        moderatorId,
      );
      expect(updated).toMatchObject({ isActive: false, pricePerNight: 120 });
    });

    it('an edit changes only the fields sent (the DTO carries the rest as undefined)', async () => {
      const id = await hotel();
      const r1 = await room(id, '101');
      // The validated DTO instance has every declared field, unsent ones undefined.
      const priceOnly = {
        beds: undefined,
        maxOccupancy: undefined,
        pricePerNight: 650,
        isActive: undefined,
      };
      const priced = await hotels.updateRoom(id, r1, priceOnly, moderatorId);
      expect(priced).toMatchObject({ isActive: true, pricePerNight: 650 });

      const deactivated = await hotels.updateRoom(
        id,
        r1,
        { ...priceOnly, pricePerNight: undefined, isActive: false },
        moderatorId,
      );
      expect(deactivated).toMatchObject({
        isActive: false,
        pricePerNight: 650,
      });
      expect(deactivated.beds).toBeGreaterThan(0);
    });

    it('a room that was ever reserved cannot be deleted; a fresh one can, with its ranges', async () => {
      const id = await hotel();
      const reserved = await room(id, '101');
      await booking(id, reserved, -10, -8, 'Cancelled');
      await expect(
        hotels.deleteRoom(id, reserved, moderatorId),
      ).rejects.toBeInstanceOf(ConflictException);

      const fresh = await room(id, '102');
      await open(id, fresh, 1, 30);
      await hotels.deleteRoom(id, fresh, moderatorId);
      expect(await col('rooms').countDocuments({ roomNumber: '102' })).toBe(0);
      expect(
        await col('roomavailabilities').countDocuments({
          roomId: new Types.ObjectId(fresh),
        }),
      ).toBe(0);
    });

    it.each([
      [
        'updateRoom',
        (id: string) => hotels.updateRoom(id, 'abc', {}, moderatorId),
      ],
      ['deleteRoom', (id: string) => hotels.deleteRoom(id, 'abc', moderatorId)],
      [
        'updateRoomAvailability',
        (id: string) =>
          hotels.updateRoomAvailability(
            id,
            'abc',
            {
              type: AvailabilityRangeType.BLOCKED,
              startDate: day(1),
              endDate: day(2),
            },
            moderatorId,
          ),
      ],
    ])('a malformed room id in %s is 400', async (_label, call) => {
      await expect(call(await hotel())).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  // ---- HTL-04 / HTL-05 / HTL-06 availability ----------------------------

  describe('availability (HTL-04, HTL-05, HTL-06)', () => {
    it('ranges may touch but not overlap', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 10);
      await open(id, r, 10, 20);
      await expect(open(id, r, 5, 12)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('blocking over a Confirmed reservation or an unexpired hold is rejected', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 30);
      await booking(id, r, 5, 7);
      const block = (from: number, to: number) =>
        hotels.updateRoomAvailability(
          id,
          r,
          {
            type: AvailabilityRangeType.BLOCKED,
            startDate: day(from),
            endDate: day(to),
          },
          moderatorId,
        );
      await expect(block(6, 8)).rejects.toBeInstanceOf(ConflictException);
      await expect(block(7, 9)).resolves.toMatchObject({ type: 'BLOCKED' });
    });

    it('only the hotel moderator can lift a block (HTL-06)', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 30);
      const blocked = await hotels.updateRoomAvailability(
        id,
        r,
        {
          type: AvailabilityRangeType.BLOCKED,
          startDate: day(7),
          endDate: day(9),
        },
        moderatorId,
      );
      const bookable = await col('roomavailabilities').findOne({
        type: 'BOOKABLE',
      });
      const lift = (rangeId: string, by = moderatorId) =>
        hotels.unblockRoomDates(id, r, rangeId, by);

      await expect(
        lift(String(blocked._id), new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(lift(String(bookable!._id))).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(lift('abc')).rejects.toBeInstanceOf(BadRequestException);

      await lift(String(blocked._id));
      const left = await col('roomavailabilities').find().toArray();
      expect(left.map((range) => range.type as string)).toEqual(['BOOKABLE']);
      await expect(lift(String(blocked._id))).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('replacing a range keeps the other ranges and removes only the overlapping one', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 10);
      await open(id, r, 20, 30);

      await hotels.updateRoomAvailability(
        id,
        r,
        {
          type: AvailabilityRangeType.BOOKABLE,
          startDate: day(1),
          endDate: day(15),
        },
        moderatorId,
      );

      const ranges = await col('roomavailabilities')
        .find({ roomId: new Types.ObjectId(r) })
        .sort({ startDate: 1 })
        .toArray();
      expect(
        ranges.map((x) => [x.startDate as Date, x.endDate as Date]),
      ).toEqual([
        [date(1), date(15)],
        [date(20), date(30)],
      ]);
    });

    it('cannot remove availability under a Confirmed reservation', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 30);
      await booking(id, r, 10, 12);

      await expect(
        hotels.updateRoomAvailability(
          id,
          r,
          {
            type: AvailabilityRangeType.BOOKABLE,
            startDate: day(1),
            endDate: day(11),
          },
          moderatorId,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(await col('roomavailabilities').countDocuments()).toBe(1);
    });

    it('protects every night of a pending reservation until the hold expires', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 30);
      const held = await booking(id, r, 10, 12, 'Pending Payment', {
        holdExpiresAt: new Date(Date.now() + 60_000),
      });
      const shorten = () =>
        hotels.updateRoomAvailability(
          id,
          r,
          {
            type: AvailabilityRangeType.BOOKABLE,
            startDate: day(1),
            endDate: day(11),
          },
          moderatorId,
        );
      await expect(shorten()).rejects.toBeInstanceOf(ConflictException);
      await col('hotelbookings').updateOne(
        { _id: held },
        { $set: { holdExpiresAt: new Date(Date.now() - 1) } },
      );
      await expect(shorten()).resolves.toBeDefined();
    });

    it('a reservation spanning two adjacent ranges stays covered when one is replaced', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 10);
      await open(id, r, 10, 20);
      await booking(id, r, 8, 12);

      // Replace the second range by a longer one: 8-12 is still covered.
      await expect(
        hotels.updateRoomAvailability(
          id,
          r,
          {
            type: AvailabilityRangeType.BOOKABLE,
            startDate: day(10),
            endDate: day(25),
          },
          moderatorId,
        ),
      ).resolves.toBeDefined();
    });

    it('a failed replacement keeps the old ranges (one transaction)', async () => {
      const id = await hotel();
      const r = await room(id, '101');
      await open(id, r, 1, 30);
      const spy = jest
        .spyOn(availabilityModel, 'create')
        .mockRejectedValueOnce(new Error('disk full'));

      await expect(
        hotels.updateRoomAvailability(
          id,
          r,
          {
            type: AvailabilityRangeType.BOOKABLE,
            startDate: day(1),
            endDate: day(40),
          },
          moderatorId,
        ),
      ).rejects.toThrow('disk full');
      spy.mockRestore();

      const ranges = await col('roomavailabilities').find().toArray();
      expect(
        ranges.map((x) => [x.startDate as Date, x.endDate as Date]),
      ).toEqual([[date(1), date(30)]]);
    });

    it('a block and a hold on the same room at the same moment never both succeed', async () => {
      const id = await hotel();
      for (let i = 0; i < 6; i++) {
        const r = await room(id, `R${i}`);
        await open(id, r, 1, 30);
        const [blocked, held] = await Promise.allSettled([
          hotels.updateRoomAvailability(
            id,
            r,
            {
              type: AvailabilityRangeType.BLOCKED,
              startDate: day(5),
              endDate: day(8),
            },
            moderatorId,
          ),
          hold(id, [r], 6, 7),
        ]);
        expect([blocked.status, held.status].sort()).toEqual([
          'fulfilled',
          'rejected',
        ]);
      }
    });
  });

  // ---- HTL-08 calendar ---------------------------------------------------

  describe('room calendar (HTL-08)', () => {
    it('Booked (with reference) for Confirmed AND Completed stays, Blocked, Available', async () => {
      const id = await hotel();
      const past = await room(id, '101');
      const current = await room(id, '102');
      const blocked = await room(id, '103');
      const free = await room(id, '104');
      const closed = await room(id, '105');
      for (const r of [past, current, blocked, free])
        await open(id, r, -10, 30);
      await booking(id, past, -6, -4, 'Completed', {
        bookingReference: 'HTL-PAST',
      });
      await booking(id, current, -5, -3, 'Confirmed', {
        bookingReference: 'HTL-NOW',
      });
      await hotels.updateRoomAvailability(
        id,
        blocked,
        {
          type: AvailabilityRangeType.BLOCKED,
          startDate: day(-5),
          endDate: day(-4),
        },
        moderatorId,
      );

      const calendar = await hotels.getHotelAvailabilityCalendar(
        id,
        day(-6),
        day(-2),
        moderatorId,
      );
      const byNumber = Object.fromEntries(
        calendar.map((c) => [
          c.roomNumber,
          [c.status, c.reservationReferences],
        ]),
      );
      expect(byNumber).toEqual({
        '101': ['Booked', ['HTL-PAST']],
        '102': ['Booked', ['HTL-NOW']],
        '103': ['Blocked', []],
        '104': ['Available', []],
        '105': ['Blocked', []], // never made bookable
      });
      expect(closed).toBeDefined();
    });

    it('another moderator cannot see it', async () => {
      const id = await hotel();
      await expect(
        hotels.getHotelAvailabilityCalendar(
          id,
          day(1),
          day(2),
          otherModeratorId,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('moderator dashboard (GET /api/hotels/mine)', () => {
    it('returns the assigned hotel, every room and only ranges not yet ended', async () => {
      const id = await hotel();
      const active = await room(id, '101');
      const inactive = await room(id, '102');
      await hotels.updateRoom(id, inactive, { isActive: false }, moderatorId);
      await open(id, active, 5, 10);
      await availabilityModel.create({
        hotelId: new Types.ObjectId(id),
        roomId: new Types.ObjectId(active),
        type: AvailabilityRangeType.BOOKABLE,
        startDate: date(-10),
        endDate: date(-5),
      });

      const mine = await hotels.getModeratorHotel(moderatorId);
      expect(mine._id.toString()).toBe(id);
      expect(mine).not.toHaveProperty('moderatorId');
      expect(mine.rooms.map((r) => [r.roomNumber, r.isActive])).toEqual([
        ['101', true],
        ['102', false],
      ]);
      expect(mine.rooms[0].ranges).toHaveLength(1);
      expect(mine.rooms[0].ranges[0].startDate).toEqual(date(5));
    });

    it('404 when no hotel is assigned to the moderator', async () => {
      await hotel();
      await expect(
        hotels.getModeratorHotel(otherModeratorId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ---- HTL-09 / HTL-10 ---------------------------------------------------

  describe('policies (HTL-09, HTL-10)', () => {
    it('rejects duplicate thresholds and stores tiers sorted, highest first', async () => {
      const id = await hotel();
      await expect(
        hotels.updatePolicies(
          id,
          {
            checkInTime: '14:00',
            checkOutTime: '11:00',
            cancellationTiers: [
              { daysBeforeCheckIn: 2, refundPercentage: 50 },
              { daysBeforeCheckIn: 2, refundPercentage: 10 },
            ],
          },
          moderatorId,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      const updated = await hotels.updatePolicies(
        id,
        {
          checkInTime: '15:00',
          checkOutTime: '12:00',
          cancellationTiers: [
            { daysBeforeCheckIn: 2, refundPercentage: 50 },
            { daysBeforeCheckIn: 7, refundPercentage: 100 },
          ],
        },
        moderatorId,
      );
      expect(
        updated.policy.cancellationTiers.map((t) => t.daysBeforeCheckIn),
      ).toEqual([7, 2]);
      expect(updated.policy.checkInTime).toBe('15:00');
    });
  });

  // ---- HTL-11 / HTL-12 / HTL-15 / HTL-18: one availability rule ----------

  describe('free rooms: search, room list and hold agree (HTL-11, HTL-15, HTL-18)', () => {
    it('a stay across two adjacent ranges is offered, found and can be held', async () => {
      const id = await hotel();
      const r = await room(id, '301');
      await open(id, r, 1, 10);
      await open(id, r, 10, 30);

      const rooms = await hotels.getAvailableRoomsForHotel(id, day(5), day(15));
      expect(rooms.map((x) => x.roomNumber)).toEqual(['301']);
      expect(rooms[0]).toMatchObject({
        nights: 10,
        totalStayPrice: 1000,
        currency: 'EGP',
      });

      const found = await search({ checkIn: day(5), checkOut: day(15) });
      expect(found.items).toHaveLength(1);

      await expect(hold(id, [r], 5, 15)).resolves.toMatchObject({
        status: 'Pending Payment',
      });
    });

    it('a gap between ranges, a blocked night or a reservation makes the room unavailable everywhere', async () => {
      const id = await hotel();
      const gap = await room(id, '101');
      await open(id, gap, 1, 10);
      await open(id, gap, 11, 30);
      const blockedRoom = await room(id, '102');
      await open(id, blockedRoom, 1, 30);
      await hotels.updateRoomAvailability(
        id,
        blockedRoom,
        {
          type: AvailabilityRangeType.BLOCKED,
          startDate: day(9),
          endDate: day(10),
        },
        moderatorId,
      );
      const reserved = await room(id, '103');
      await open(id, reserved, 1, 30);
      await booking(id, reserved, 12, 14);

      expect(
        await hotels.getAvailableRoomsForHotel(id, day(5), day(15)),
      ).toEqual([]);
      expect(
        (await search({ checkIn: day(5), checkOut: day(15) })).items,
      ).toEqual([]);
      for (const r of [gap, blockedRoom, reserved]) {
        await expect(hold(id, [r], 5, 15)).rejects.toBeInstanceOf(
          ConflictException,
        );
      }
    });

    it('a multi-room hold is all or nothing', async () => {
      const id = await hotel();
      const ok = await room(id, '101');
      const taken = await room(id, '102');
      for (const r of [ok, taken]) await open(id, r, 1, 30);
      await booking(id, taken, 5, 6);

      await expect(hold(id, [ok, taken], 5, 7)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(
        await col('hotelbookings').countDocuments({
          status: 'Pending Payment',
        }),
      ).toBe(0);
    });

    it('available rooms: 400 for bad or missing dates, 404 for a deactivated hotel', async () => {
      const id = await hotel();
      await expect(
        hotels.getAvailableRoomsForHotel(id, 'abc', 'xyz'),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        hotels.getAvailableRoomsForHotel(
          id,
          undefined as never,
          undefined as never,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        hotels.getAvailableRoomsForHotel('abc', day(1), day(2)),
      ).rejects.toBeInstanceOf(BadRequestException);

      await col('hotels').updateOne({}, { $set: { isActive: false } });
      await expect(
        hotels.getAvailableRoomsForHotel(id, day(1), day(2)),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('search (HTL-11, HTL-12)', () => {
    async function hotelWithRooms() {
      const id = await hotel();
      for (const [n, occupancy, price] of [
        ['101', 2, 50],
        ['201', 4, 200],
        ['301', 2, 80],
      ] as const) {
        await open(id, await room(id, n, occupancy, price), 1, 60);
      }
      return id;
    }

    it('price, page and nights; no moderatorId in results', async () => {
      await hotelWithRooms();
      const result = await search({
        checkIn: day(20),
        checkOut: day(24),
        guests: 2,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        cheapestRoomPricePerNight: 50,
        currency: 'EGP',
        availableRoomCount: 3,
        nights: 4,
      });
      expect(result.items[0]).not.toHaveProperty('moderatorId');
      expect(result.meta).toMatchObject({
        page: 1,
        pageSize: 10,
        totalItems: 1,
      });
    });

    it('4 guests in 1 room: the price is the 4-person room, and filters use it', async () => {
      await hotelWithRooms();
      const found = await search({ guests: 4, rooms: 1 });
      expect(found.items[0].cheapestRoomPricePerNight).toBe(200);

      expect(
        (await search({ guests: 4, rooms: 1, maxPrice: 100 })).items,
      ).toEqual([]);
      expect(
        (await search({ guests: 4, rooms: 1, minPrice: 150 })).items,
      ).toHaveLength(1);
    });

    it('rooms requested must together hold the guests', async () => {
      await hotelWithRooms();
      expect((await search({ guests: 5, rooms: 1 })).items).toEqual([]);
      expect((await search({ guests: 6, rooms: 2 })).items).toHaveLength(1);
      expect((await search({ guests: 7, rooms: 2 })).items).toEqual([]);
    });

    it('sorts by price with the qualifying price', async () => {
      const cheapForTwo = await hotelWithRooms(); // fits 4 only at 200
      const other = await hotel();
      await open(other, await room(other, '1', 4, 120), 1, 60);

      const sorted = await search({ guests: 4, sortBy: 'price' });
      expect(sorted.items.map((h) => String(h._id))).toEqual([
        other,
        cheapForTwo,
      ]);
    });

    it.each([
      ['no city and no country', { cityId: undefined }],
      ['check-out before check-in', { checkIn: day(5), checkOut: day(4) }],
      ['check-in in the past', { checkIn: day(-1), checkOut: day(2) }],
      ['minPrice above maxPrice', { minPrice: 200, maxPrice: 100 }],
    ])('rejects %s with 400', async (_label, change) => {
      await expect(search(change)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('a deactivated hotel is not found', async () => {
      await hotelWithRooms();
      await col('hotels').updateMany({}, { $set: { isActive: false } });
      expect((await search()).items).toEqual([]);
    });
  });
});
