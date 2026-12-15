import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';

import { FlightBookingPayments } from '../flight-bookings/flight-booking-payments';
import { FlightChangeService } from '../flight-bookings/flight-change.service';
import { RoomAvailabilityService } from '../hotels/room-availability.service';
import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
import {
  RoomAvailability,
  RoomAvailabilitySchema,
} from '../hotels/schemas/room-availability.schema';
import { Room, RoomSchema } from '../hotels/schemas/room.schema';
import { BookingPaymentAdapter } from '../payments/booking-payment.adapter';
import { assertPaymentEligible } from '../payments/payment-eligibility';
import { CreateHotelBookingDto } from './dto/hotel-booking.dto';
import { CreateReviewDto, UpdateReviewDto } from './dto/review.dto';
import { HOTEL_NOTIFICATIONS_PORT } from './hotel-bookings.constants';
import { HotelBookingsService } from './hotel-bookings.service';
import { HotelReservationsService } from './hotel-reservations.service';
import { ReviewsService } from './reviews.service';
import {
  HotelBooking,
  HotelBookingSchema,
} from './schemas/hotel-booking.schema';
import { Review, ReviewSchema } from './schemas/review.schema';

/**
 * HTL-16..HTL-24 against a real in-memory MongoDB replica set: hold,
 * payment confirmation, expiry, completion, my reservations, cancellation
 * with refund tiers, and reviews with the hotel rating.
 */
describe('Hotel bookings and reviews (MongoDB)', () => {
  let mongo: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let connection: Connection;
  let bookings: HotelBookingsService;
  let reservations: HotelReservationsService;
  let reviews: ReviewsService;
  let payments: BookingPaymentAdapter;
  const notify = jest.fn(() => Promise.resolve());

  const userId = new Types.ObjectId();
  const otherUserId = new Types.ObjectId();
  const hotelId = new Types.ObjectId();
  const roomA = new Types.ObjectId();
  const roomB = new Types.ObjectId();
  const policyUpdatedAt = new Date('2026-11-01T12:00:00.000Z');
  const col = (name: string) => connection.collection(name);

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
          { name: Review.name, schema: ReviewSchema },
        ]),
      ],
      providers: [
        HotelBookingsService,
        HotelReservationsService,
        ReviewsService,
        RoomAvailabilityService,
        BookingPaymentAdapter,
        { provide: FlightBookingPayments, useValue: {} },
        { provide: FlightChangeService, useValue: {} },
        { provide: HOTEL_NOTIFICATIONS_PORT, useValue: { notify } },
      ],
    }).compile();
    connection = moduleRef.get(getConnectionToken());
    bookings = moduleRef.get(HotelBookingsService);
    reservations = moduleRef.get(HotelReservationsService);
    reviews = moduleRef.get(ReviewsService);
    payments = moduleRef.get(BookingPaymentAdapter);
    await Promise.all(
      Object.values(connection.models).map((m) => m.syncIndexes()),
    );
  });

  afterAll(async () => {
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const names = await connection.db!.listCollections().toArray();
    await Promise.all(names.map(({ name }) => col(name).deleteMany({})));
    await col('hotels').insertOne({
      _id: hotelId,
      name: 'Nile View',
      cityId: 'cairo',
      countryCode: 'EG',
      isActive: true,
      averageRating: null,
      ratingsCount: 0,
      policy: {
        checkInTime: '14:00',
        checkOutTime: '11:00',
        updatedAt: policyUpdatedAt,
        cancellationTiers: [
          { daysBeforeCheckIn: 7, refundPercentage: 100 },
          { daysBeforeCheckIn: 2, refundPercentage: 50 },
        ],
      },
    });
    await col('rooms').insertMany([
      {
        _id: roomA,
        hotelId,
        roomNumber: '101',
        type: 'Double',
        beds: 1,
        maxOccupancy: 2,
        pricePerNight: 100,
        isActive: true,
      },
      {
        _id: roomB,
        hotelId,
        roomNumber: '201',
        type: 'Family',
        beds: 2,
        maxOccupancy: 4,
        pricePerNight: 250.5,
        isActive: true,
      },
    ]);
    await col('roomavailabilities').insertMany(
      [roomA, roomB].map((roomId) => ({
        hotelId,
        roomId,
        type: 'BOOKABLE',
        startDate: date(-30),
        endDate: date(90),
      })),
    );
  });

  const holdInput = (
    from: number,
    to: number,
    rooms = [{ roomId: roomA.toString(), adults: 2 }],
  ): CreateHotelBookingDto => ({
    hotelId: hotelId.toString(),
    checkIn: day(from),
    checkOut: day(to),
    rooms: rooms.map((r) => ({ childrenAges: [], ...r })),
    acceptPolicies: true,
    policyUpdatedAt: policyUpdatedAt.toISOString(),
  });

  const hold = (
    from: number,
    to: number,
    rooms?: Parameters<typeof holdInput>[2],
  ) => bookings.createHold(userId.toString(), holdInput(from, to, rooms));

  const confirm = (id: string, pi = 'pi_test_1') =>
    bookings.confirmPaymentForStripe(id, pi);

  async function stay(from: number, to: number, status: string) {
    const _id = new Types.ObjectId();
    await col('hotelbookings').insertOne({
      _id,
      userId,
      hotelId,
      rooms: [
        {
          roomId: roomA,
          roomNumber: '101',
          roomType: 'Double',
          adults: 1,
          childrenAges: [],
          pricePerNight: 100,
          subtotal: 100 * (to - from),
        },
      ],
      checkInDate: date(from),
      checkOutDate: date(to),
      nights: to - from,
      totalPrice: 100 * (to - from),
      currency: 'EGP',
      status,
      refundStatus: 'None',
      bookingReference: `HTL-${_id.toString().slice(-6).toUpperCase()}`,
    });
    return _id.toString();
  }

  describe('hotel policy acceptance (PAY-02)', () => {
    it('requires the displayed timestamp when the checkbox is checked', async () => {
      const dto = plainToInstance(CreateHotelBookingDto, {
        ...holdInput(10, 12),
        policyUpdatedAt: undefined,
      });
      const errors = await validate(dto);
      expect(errors.map((error) => error.property)).toContain(
        'policyUpdatedAt',
      );
      await expect(bookings.createHold(userId.toString(), dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects a policy changed since the traveler viewed it without holding rooms', async () => {
      const dto = holdInput(10, 12);
      await col('hotels').updateOne(
        { _id: hotelId },
        {
          $set: {
            'policy.checkInTime': '15:00',
            'policy.updatedAt': new Date(),
          },
        },
      );

      await expect(bookings.createHold(userId.toString(), dto)).rejects.toThrow(
        'Hotel policy changed.',
      );
      expect(await col('hotelbookings').countDocuments()).toBe(0);
      expect(await col('rooms').countDocuments({ hasBeenReserved: true })).toBe(
        0,
      );
    });

    it('keeps payment blocked for a hold created without acceptance', async () => {
      const held = await bookings.createHold(userId.toString(), {
        ...holdInput(10, 12),
        acceptPolicies: false,
      });
      expect(held.policiesAcceptedAt).toBeNull();
      expect(held.acceptedPolicyUpdatedAt).toBeNull();
      const payable = await payments.getPayableBooking(
        'hotel',
        held.id,
        userId.toString(),
      );
      expect(() => assertPaymentEligible(payable, userId.toString())).toThrow(
        ForbiddenException,
      );
    });

    it('stores acceptance of the displayed version and blocks payment if the version later changes', async () => {
      const held = await hold(10, 12);
      expect(held.policiesAcceptedAt).toBeInstanceOf(Date);
      expect(held.acceptedPolicyUpdatedAt).toEqual(policyUpdatedAt);
      const payable = await payments.getPayableBooking(
        'hotel',
        held.id,
        userId.toString(),
      );
      expect(payable?.policiesAcceptedAt).toEqual(held.policiesAcceptedAt);
      expect(() =>
        assertPaymentEligible(payable, userId.toString()),
      ).not.toThrow();

      await col('hotels').updateOne(
        { _id: hotelId },
        { $set: { 'policy.updatedAt': new Date() } },
      );
      await expect(
        payments.getPayableBooking('hotel', held.id, userId.toString()),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('hold and payment (HTL-16, HTL-17, HTL-18)', () => {
    it.each([undefined, 'USD'])(
      'uses EGP for the hold and payment with the old currency setting %s',
      async (oldCurrencySetting) => {
        const environment = jest.replaceProperty(process, 'env', {
          ...process.env,
          PAYMENT_BOOKING_CURRENCY: oldCurrencySetting,
        });

        try {
          const held = await hold(10, 12);
          expect(held).toMatchObject({ currency: 'EGP', totalPrice: 200 });
          await expect(
            payments.getPayableBooking('hotel', held.id, userId.toString()),
          ).resolves.toMatchObject({ currency: 'EGP', amountMinor: 20000 });
        } finally {
          environment.restore();
        }
      },
    );

    it('one Pending Payment reservation for several rooms, prices copied, total right', async () => {
      const held = await hold(10, 13, [
        { roomId: roomA.toString(), adults: 1 },
        { roomId: roomB.toString(), adults: 2, childrenAges: [4, 9] } as never,
      ]);

      expect(held).toMatchObject({
        status: 'Pending Payment',
        nights: 3,
        totalPrice: 1051.5, // 3 x 100 + 3 x 250.5
        holdMinutes: 10,
      });
      expect(await col('rooms').countDocuments({ hasBeenReserved: true })).toBe(
        2,
      );
    });

    it('a price change later does not change the reservation (HTL-05)', async () => {
      const held = await hold(10, 12);
      await col('rooms').updateOne(
        { _id: roomA },
        { $set: { pricePerNight: 999 } },
      );
      await confirm(held.id);
      const detail = await reservations.getMine(userId.toString(), held.id);
      expect(detail).toMatchObject({ totalPrice: 200, currency: 'EGP' });
    });

    it('confirmation: reference, status and a notification WITH the details (HTL-17)', async () => {
      const held = await hold(10, 12);

      await expect(confirm(held.id)).resolves.toBe('confirmed');

      const stored = (await col('hotelbookings').findOne({}))!;
      expect(stored.status).toBe('Confirmed');
      expect(stored.bookingReference).toMatch(/^HTL-[0-9A-F]{10}$/);
      expect(notify).toHaveBeenCalledWith(
        userId.toString(),
        expect.objectContaining({
          type: 'hotel_booking_confirmed',
          message: expect.stringContaining(
            `at Nile View is confirmed: ${day(10)} to ${day(12)} (2 nights), room 101, total 200 EGP`,
          ) as string,
          data: expect.objectContaining({
            hotelName: 'Nile View',
            checkInDate: day(10),
            rooms: ['101'],
            totalPrice: 200,
          }) as object,
        }),
      );
    });

    it('a duplicate webhook is safe; a second payment is refused', async () => {
      const held = await hold(10, 12);
      await confirm(held.id, 'pi_one');
      await expect(confirm(held.id, 'pi_one')).resolves.toBe('confirmed');
      await expect(confirm(held.id, 'pi_two')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('an expired hold is not confirmed and frees the room (GEN-11)', async () => {
      const held = await hold(10, 12);
      await col('hotelbookings').updateOne(
        {},
        { $set: { holdExpiresAt: new Date(Date.now() - 1000) } },
      );

      await expect(confirm(held.id)).resolves.toBe('expired');
      await bookings.expireStaleHolds();
      expect((await col('hotelbookings').findOne({}))!.status).toBe('Expired');
      await expect(hold(10, 12)).resolves.toMatchObject({
        status: 'Pending Payment',
      });
    });

    it.each([
      ['check-in in the past', -1, 2],
      ['check-out not after check-in', 5, 5],
    ])('rejects %s', async (_label, from, to) => {
      await expect(hold(from, to)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects too many guests, a duplicate room and no adult', async () => {
      await expect(
        hold(10, 12, [{ roomId: roomA.toString(), adults: 3 }]),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        hold(10, 12, [
          { roomId: roomA.toString(), adults: 1 },
          { roomId: roomA.toString(), adults: 1 },
        ]),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        hold(10, 12, [
          { roomId: roomA.toString(), adults: 0, childrenAges: [5] } as never,
        ]),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('my reservations and cancellation (HTL-20, HTL-21)', () => {
    it('groups: Upcoming = Confirmed, Past = Completed, Cancelled; stays complete after check-out', async () => {
      await stay(10, 12, 'Confirmed');
      await stay(-5, -2, 'Confirmed'); // check-out passed -> Completed
      await stay(20, 21, 'Cancelled');
      await stay(30, 31, 'Expired');

      const upcoming = await reservations.listMine(userId.toString(), {});
      expect(upcoming.counts).toEqual({
        upcoming: 1,
        pending: 1,
        past: 1,
        cancelled: 1,
      });
      const unpaid = await reservations.listMine(userId.toString(), {
        group: 'pending',
      });
      expect(unpaid.items.map((item) => item.status)).toEqual(['Expired']);
      expect(upcoming.items[0]).toMatchObject({
        hotel: { name: 'Nile View' },
        guests: { adults: 1, children: 0 },
      });
      const past = await reservations.listMine(userId.toString(), {
        group: 'past',
      });
      expect(past.items[0].status).toBe('Completed');
      // Nobody else sees them.
      expect(
        (await reservations.listMine(otherUserId.toString(), {})).items,
      ).toEqual([]);
    });

    it.each([
      // days ahead, nights (100 a night), refund %, refund amount
      [10, 10, 100, 1000], // 7 days or more: 100%
      [3, 3, 50, 150], // 2 to 6 days: 50%
      [1, 1, 0, 0], // under 2 days: no tier applies, 0%
    ])(
      'cancelling %i days before check-in (%i nights) refunds %i%% = %i',
      async (daysAhead, nights, percentage, amount) => {
        const id = await stay(daysAhead, daysAhead + nights, 'Confirmed');
        const preview = await reservations.previewCancellation(
          userId.toString(),
          id,
        );
        expect(preview).toMatchObject({
          currency: 'EGP',
          refundPercentage: percentage,
          refundAmount: amount,
        });

        const cancelled = await reservations.cancel(userId.toString(), id);
        expect(cancelled).toMatchObject({
          status: 'Cancelled',
          currency: 'EGP',
          refund: { percentage, amount },
        });
      },
    );

    it('refunds by the tiers the guest accepted, not a later policy (HTL-21)', async () => {
      const id = await stay(10, 12, 'Confirmed');
      await col('hotelbookings').updateOne(
        { _id: new Types.ObjectId(id) },
        {
          $set: {
            acceptedCancellationTiers: [
              { daysBeforeCheckIn: 7, refundPercentage: 100 },
            ],
          },
        },
      );
      // The hotel later drops to no refund at all.
      await col('hotels').updateOne(
        { _id: hotelId },
        { $set: { 'policy.cancellationTiers': [] } },
      );
      await expect(
        reservations.cancel(userId.toString(), id),
      ).resolves.toMatchObject({ refund: { percentage: 100, amount: 200 } });
    });

    it('keeps the accepted tiers on a new booking (HTL-21)', async () => {
      await bookings.createHold(userId.toString(), holdInput(10, 12));
      const stored = await col('hotelbookings').findOne({ userId });
      expect(stored?.acceptedCancellationTiers).toEqual([
        { daysBeforeCheckIn: 7, refundPercentage: 100 },
        { daysBeforeCheckIn: 2, refundPercentage: 50 },
      ]);
    });

    it("cannot cancel on or after the check-in date, twice, or someone else's", async () => {
      const today = await stay(0, 2, 'Confirmed');
      await expect(
        reservations.cancel(userId.toString(), today),
      ).rejects.toBeInstanceOf(BadRequestException);

      const id = await stay(10, 12, 'Confirmed');
      await expect(
        reservations.cancel(otherUserId.toString(), id),
      ).rejects.toThrow('Reservation not found');
      await reservations.cancel(userId.toString(), id);
      await expect(
        reservations.cancel(userId.toString(), id),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('reviews (HTL-23, HTL-24, GEN-10)', () => {
    it('only after check-out, once per reservation; the rating is recalculated', async () => {
      const upcoming = await stay(10, 12, 'Confirmed');
      await expect(
        reviews.create(userId.toString(), upcoming, { rating: 5 }),
      ).rejects.toBeInstanceOf(BadRequestException);

      const done = await stay(-5, -2, 'Confirmed');
      const review = await reviews.create(userId.toString(), done, {
        rating: 4,
        comment: 'Good',
      });
      await expect(
        reviews.create(userId.toString(), done, { rating: 5 }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(await col('hotels').findOne({ _id: hotelId })).toMatchObject({
        averageRating: 4,
        ratingsCount: 1,
      });

      await reviews.update(userId.toString(), review.id, { rating: 2 });
      expect(
        (await col('hotels').findOne({ _id: hotelId }))!.averageRating,
      ).toBe(2);

      await reviews.remove(userId.toString(), review.id);
      expect(await col('hotels').findOne({ _id: hotelId })).toMatchObject({
        averageRating: null,
        ratingsCount: 0,
      });
    });

    it('a review hidden by an admin is still shown to its author in the reservation', async () => {
      const done = await stay(-5, -2, 'Confirmed');
      const review = await reviews.create(userId.toString(), done, {
        rating: 4,
      });
      await reviews.setHidden(new Types.ObjectId(review.id), true);

      const publicList = await reviews.listForHotel(hotelId.toString(), {});
      expect(publicList.items).toEqual([]);

      const detail = await reservations.getMine(userId.toString(), done);
      expect(detail.review).toMatchObject({
        id: review.id,
        rating: 4,
        isHidden: true,
      });
    });

    it.each([
      ['rating: null', UpdateReviewDto, { rating: null }],
      ['comment: null', UpdateReviewDto, { comment: null }],
      [
        'a create with comment: null',
        CreateReviewDto,
        { rating: 4, comment: null },
      ],
    ])(
      '%s is rejected by validation (400, not a 500)',
      async (_label, dto, body) => {
        const errors = await validate(
          plainToInstance<object, object>(
            dto as new () => object,
            body as object,
          ),
        );
        expect(errors.length).toBeGreaterThan(0);
      },
    );

    it('omitted fields are still optional', async () => {
      expect(
        await validate(plainToInstance(UpdateReviewDto, { comment: 'ok' })),
      ).toEqual([]);
      expect(
        await validate(plainToInstance(CreateReviewDto, { rating: 3 })),
      ).toEqual([]);
    });
  });
});
