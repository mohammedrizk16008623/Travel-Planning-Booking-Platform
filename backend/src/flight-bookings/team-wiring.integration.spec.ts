import { ConflictException } from '@nestjs/common';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';

import { Airline, AirlineSchema } from '../airlines/schemas/airline.schema';
import {
  Flight,
  FlightSchema,
  FlightStatus,
} from '../flights/schemas/flight.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  RefAirportSchema,
  RefCitySchema,
} from '../itineraries/schemas/reference-data.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { AirlineFlightBookingsService } from './airline-flight-bookings.service';
import { FlightBookingPayments } from './flight-booking-payments';
import {
  CabinClass,
  FlightBookingStatus,
  PassengerType,
} from './flight-bookings.constants';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightChangeService } from './flight-change.service';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import { ChangeLeg } from './dto/change-flight.dto';
import { FlightNotifier } from './flight-notifier';
import { FlightsCatalogAdapter } from './flights-catalog.adapter';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import { SeatSelectionService } from './seat-selection.service';
import {
  FlightBooking,
  FlightBookingSchema,
} from './schemas/flight-booking.schema';
import {
  FlightScheduleBookingsReader,
  ItineraryFlightBookingsReader,
} from './team-ports';

/**
 * Flight bookings wired to the team's real flights, airlines and airports,
 * and the bridges other modules use (PAY-01 payments, ITN-27 itineraries,
 * flight schedule changes), against a real in-memory MongoDB replica set
 * (holds run in transactions).
 */
describe('Flight bookings wired to the team modules (MongoDB)', () => {
  let mongo: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let bookings: FlightBookingsService;
  let mine: MyFlightBookingsService;
  let payments: FlightBookingPayments;
  let catalog: FlightsCatalogAdapter;
  let itinerary: ItineraryFlightBookingsReader;
  let schedule: FlightScheduleBookingsReader;
  let airlineBookings: AirlineFlightBookingsService;
  let flights: Model<Flight>;
  let bookingModel: Model<FlightBooking>;
  const notify = jest.fn(() => Promise.resolve());

  const user = new Types.ObjectId();
  const otherUser = new Types.ObjectId();
  const moderator = new Types.ObjectId();
  let flightId: string;
  let laterFlightId: string;
  let changes: FlightChangeService;
  let seatPicker: SeatSelectionService;
  const departure = new Date(Date.now() + 10 * 24 * 3600 * 1000);

  const passport = { passportNumber: 'A1234567', passportExpiry: '2035-01-01' };
  const passengers = [
    {
      type: PassengerType.ADULT,
      firstName: 'Mona',
      lastName: 'Hassan',
      dateOfBirth: '1995-03-14',
      nationality: 'EG',
      ...passport,
      extraBags: 1,
    },
    {
      type: PassengerType.ADULT,
      firstName: 'Omar',
      lastName: 'Hassan',
      dateOfBirth: '1990-01-02',
      nationality: 'EG',
      ...passport,
      extraBags: 0,
    },
    {
      type: PassengerType.INFANT,
      firstName: 'Yara',
      lastName: 'Hassan',
      dateOfBirth: new Date(Date.now() - 200 * 24 * 3600 * 1000)
        .toISOString()
        .slice(0, 10),
      nationality: 'EG',
      ...passport,
      extraBags: 0,
    },
  ];

  const cabin = async () => {
    const flight = await flights.findById(flightId).lean().exec();
    const economy = flight!.cabins.find((c) => c.cabinClass === 'Economy')!;
    return {
      bookedSeats: economy.bookedSeats,
      heldSeats: economy.heldSeats,
      hasBookings: flight!.hasBookings,
    };
  };

  const hold = (adults = 2, infants = 1) =>
    bookings.createHold(user.toString(), {
      segments: [{ flightId, cabinClass: CabinClass.ECONOMY }],
      passengers: { adults, children: 0, infants },
    });

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: FlightBooking.name, schema: FlightBookingSchema },
          { name: Flight.name, schema: FlightSchema },
          { name: Airline.name, schema: AirlineSchema },
          { name: ITINERARY_AIRPORT_MODEL, schema: RefAirportSchema },
          { name: ITINERARY_CITY_MODEL, schema: RefCitySchema },
        ]),
      ],
      providers: [
        FlightBookingsService,
        MyFlightBookingsService,
        FlightNotifier,
        { provide: NotificationsService, useValue: { notify } },
        FlightsCatalogAdapter,
        { provide: FLIGHT_CATALOG_PORT, useExisting: FlightsCatalogAdapter },
        FlightBookingPayments,
        ItineraryFlightBookingsReader,
        FlightScheduleBookingsReader,
        AirlineFlightBookingsService,
        FlightChangeService,
        SeatSelectionService,
      ],
    }).compile();
    await moduleRef.init();

    bookings = moduleRef.get(FlightBookingsService);
    mine = moduleRef.get(MyFlightBookingsService);
    payments = moduleRef.get(FlightBookingPayments);
    catalog = moduleRef.get(FlightsCatalogAdapter);
    itinerary = moduleRef.get(ItineraryFlightBookingsReader);
    schedule = moduleRef.get(FlightScheduleBookingsReader);
    airlineBookings = moduleRef.get(AirlineFlightBookingsService);
    changes = moduleRef.get(FlightChangeService);
    seatPicker = moduleRef.get(SeatSelectionService);
    flights = moduleRef.get(getModelToken(Flight.name));
    bookingModel = moduleRef.get(getModelToken(FlightBooking.name));
    await bookingModel.createCollection();
    await flights.createCollection();

    const airline = await moduleRef
      .get<Model<Airline>>(getModelToken(Airline.name))
      .create({
        name: 'EgyptAir',
        code: 'MS',
        moderatorId: moderator,
        baggagePolicy: { extraBagPrice: 50, maxExtraBagsPerPassenger: 2 },
      });
    await moduleRef
      .get<Model<unknown>>(getModelToken(ITINERARY_CITY_MODEL))
      .create([
        { city_id: 'c-cai', name: 'Cairo', country_code: 'EG' },
        { city_id: 'c-par', name: 'Paris', country_code: 'FR' },
      ]);
    await moduleRef
      .get<Model<unknown>>(getModelToken(ITINERARY_AIRPORT_MODEL))
      .create([
        {
          iata_code: 'CAI',
          name: 'Cairo International',
          city_id: 'c-cai',
          country_code: 'EG',
          time_zone: 'Africa/Cairo',
        },
        {
          iata_code: 'CDG',
          name: 'Charles de Gaulle',
          city_id: 'c-par',
          country_code: 'FR',
          time_zone: 'Europe/Paris',
        },
      ]);
    const flight = await flights.create({
      airlineId: airline._id,
      flightNumber: 'MS799',
      departureAirport: 'CAI',
      arrivalAirport: 'CDG',
      departureTimeUtc: departure,
      arrivalTimeUtc: new Date(departure.getTime() + 5 * 3600 * 1000),
      departureLocalDate: departure.toISOString().slice(0, 10),
      cabins: [
        {
          cabinClass: 'Economy',
          totalSeats: 4,
          price: 100,
          freeBaggageAllowance: 1,
          maxWeightPerBagKg: 23,
        },
      ],
    });
    flightId = flight._id.toString();
    // FLT-27: a dearer flight on the same route two days later.
    const later = new Date(departure.getTime() + 2 * 24 * 3600 * 1000);
    const laterFlight = await flights.create({
      airlineId: airline._id,
      flightNumber: 'MS801',
      departureAirport: 'CAI',
      arrivalAirport: 'CDG',
      departureTimeUtc: later,
      arrivalTimeUtc: new Date(later.getTime() + 5 * 3600 * 1000),
      departureLocalDate: later.toISOString().slice(0, 10),
      cabins: [
        {
          cabinClass: 'Economy',
          totalSeats: 4,
          price: 150,
          freeBaggageAllowance: 1,
          maxWeightPerBagKg: 23,
        },
      ],
    });
    laterFlightId = laterFlight._id.toString();
  }, 120_000);

  afterAll(async () => {
    await moduleRef?.close();
    await mongo?.stop();
  });

  // Each test starts from an empty flight, so one failure does not fill the
  // cabin for the next.
  beforeEach(async () => {
    await bookingModel.deleteMany({});
    await bookings.refreshSeatCounters([
      `${flightId}:Economy`,
      `${laterFlightId}:Economy`,
    ]);
  });

  it('reads a flight from the flights module: EGP, FLT-12 fares, baggage, airports', async () => {
    const flight = await catalog.findFlightForBooking(flightId);
    expect(flight).toMatchObject({
      flightNumber: 'MS799',
      airline: {
        name: 'EgyptAir',
        code: 'MS',
        moderatorId: moderator.toString(),
      },
      origin: {
        iata: 'CAI',
        city: 'Cairo',
        countryCode: 'EG',
        timeZone: 'Africa/Cairo',
      },
      destination: { iata: 'CDG', timeZone: 'Europe/Paris' },
      bookable: true,
      currency: 'EGP',
    });
    expect(flight!.cabins).toEqual([
      {
        cabinClass: 'Economy',
        capacity: 4,
        fares: { adult: 100, child: 100, infant: 10 },
        baggage: {
          includedBags: 1,
          maxKgPerBag: 23,
          extraBagPrice: 50,
          maxExtraBags: 2,
        },
      },
    ]);
    expect(await catalog.findFlightForBooking('not-an-id')).toBeNull();
    expect(
      await catalog.findFlightForBooking(new Types.ObjectId().toString()),
    ).toBeNull();
  });

  it('a hold updates the flight seat counters in the same transaction', async () => {
    const held = await hold();
    expect(held.price.fareTotal).toBe(210);
    expect(await cabin()).toEqual({
      bookedSeats: 0,
      heldSeats: 2,
      hasBookings: true,
    });

    // The adapter refuses counts above the cabin size (e.g. capacity was
    // lowered by the airline after the user saw the flight).
    await expect(
      catalog.syncSeatCounters(flightId, CabinClass.ECONOMY, {
        bookedSeats: 3,
        heldSeats: 2,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    // Only 2 of the 4 seats are left.
    await expect(hold(3, 0)).rejects.toBeInstanceOf(ConflictException);
    await bookingModel.deleteMany({});
    await bookings.refreshSeatCounters([`${flightId}:Economy`]);
    expect(await cabin()).toMatchObject({ heldSeats: 0, hasBookings: true });
  });

  it('uses the airline policy agreed for the hold to calculate the refund (FLT-09)', async () => {
    const airlines = moduleRef.get<Model<Airline>>(getModelToken(Airline.name));
    const filter = { code: 'MS' };
    await airlines.updateOne(filter, {
      $set: {
        cancellationPolicy: {
          tiers: [
            { daysBeforeDeparture: 1, refundPercentage: 30 },
            { daysBeforeDeparture: 7, refundPercentage: 80 },
            { daysBeforeDeparture: 14, refundPercentage: 100 },
          ],
        },
      },
    });
    try {
      const held = await hold(1, 0);
      expect(held.policies[0].cancellationTiers).toEqual([
        { hoursBeforeDeparture: 336, refundPercentage: 100 },
        { hoursBeforeDeparture: 168, refundPercentage: 80 },
        { hoursBeforeDeparture: 24, refundPercentage: 30 },
      ]);
      await bookings.submitDetails(user.toString(), {
        bookingId: held.id,
        passengers: [passengers[0]],
        acceptPolicies: true,
      });
      await payments.confirmPaidBooking(held.id, 'pi_policy_snapshot');

      await airlines.updateOne(filter, {
        $set: { cancellationPolicy: { tiers: [] } },
      });
      await expect(
        mine.previewCancellation(user.toString(), held.id),
      ).resolves.toMatchObject({
        totalPaid: 150,
        refundAmount: 120,
        refundPercentage: 80,
      });
    } finally {
      await airlines.updateOne(filter, { $set: { cancellationPolicy: null } });
    }
  });

  it.each([FlightStatus.DEPARTED, FlightStatus.CANCELLED])(
    'reports %s and refuses to confirm the existing hold (FLT-30)',
    async (status) => {
      const held = await hold(1, 0);
      await bookings.submitDetails(user.toString(), {
        bookingId: held.id,
        passengers: [passengers[0]],
        acceptPolicies: true,
      });
      const changes =
        status === FlightStatus.DEPARTED
          ? { departureTimeUtc: new Date(Date.now() - 1000) }
          : { status: FlightStatus.CANCELLED };
      await flights.updateOne({ _id: flightId }, { $set: changes });
      try {
        await expect(
          catalog.findFlightForBooking(flightId),
        ).resolves.toMatchObject({
          status,
          bookable: false,
        });
        await expect(
          airlineBookings.listFlightBookings(moderator.toString(), flightId, {
            page: 1,
          }),
        ).resolves.toMatchObject({ flight: { status } });
        await expect(hold(1, 0)).rejects.toBeInstanceOf(ConflictException);
        await expect(
          bookings.confirmPayment(held.id, 'pi_flight_unavailable'),
        ).rejects.toThrow(
          'This flight was cancelled or departs before the booking could be completed. The payment must be refunded.',
        );
        await expect(
          payments.confirmPaidBookingAtomically(
            held.id,
            'pi_flight_unavailable',
          ),
        ).resolves.toBe('expired');
        await expect(
          bookingModel.findById(held.id).lean().exec(),
        ).resolves.toMatchObject({
          status: FlightBookingStatus.PENDING_PAYMENT,
        });
        expect(await cabin()).toMatchObject({ bookedSeats: 0 });
      } finally {
        await flights.updateOne(
          { _id: flightId },
          {
            $set: {
              status: FlightStatus.SCHEDULED,
              departureTimeUtc: departure,
            },
          },
        );
      }
    },
  );

  it('pays through the PAY-01 provider shape, then shows up in itineraries and schedule changes', async () => {
    const held = await hold();
    const bookingId = held.id;

    // Before the details: no policy acceptance yet.
    let payable = await payments.getPayableBooking(bookingId, user.toString());
    expect(payable).toMatchObject({
      status: 'Pending Payment',
      policiesAcceptedAt: null,
      currency: 'EGP',
    });
    expect(
      await payments.getPayableBooking(bookingId, otherUser.toString()),
    ).toBeNull();

    await bookings.submitDetails(user.toString(), {
      bookingId,
      passengers,
      acceptPolicies: true,
    });
    payable = await payments.getPayableBooking(bookingId, user.toString());
    // 2 x 100 + infant 10 + one extra bag 50 = 260 EGP = 26000 piastres.
    expect(payable).toMatchObject({
      bookingId,
      userId: user.toString(),
      amountMinor: 26000,
      currency: 'EGP',
    });
    expect(payable!.policiesAcceptedAt).toBeInstanceOf(Date);
    expect(payable!.holdExpiresAt.getTime()).toBeGreaterThan(Date.now());

    expect(
      await payments.confirmPaidBookingAtomically(bookingId, 'pi_test_1'),
    ).toBe('confirmed');
    // A webhook retry is harmless.
    expect(
      await payments.confirmPaidBookingAtomically(bookingId, 'pi_test_1'),
    ).toBe('confirmed');
    expect(await cabin()).toMatchObject({ bookedSeats: 2, heldSeats: 0 });

    // ITN-27: only my own booking, with a short label.
    const linkable = await itinerary.findMine(user.toString(), bookingId);
    expect(linkable).toMatchObject({
      status: 'Confirmed',
      totalPrice: 260,
      label: expect.stringMatching(
        /^CAI -> CDG, \d{1,2} [A-Z][a-z]{2}$/,
      ) as unknown,
    });
    expect(linkable!.bookingReference).toEqual(expect.any(String));
    expect(
      await itinerary.findMine(otherUser.toString(), bookingId),
    ).toBeNull();
    expect(await itinerary.findMine(user.toString(), 'nope')).toBeNull();

    // Flight schedule change (flights module): who must be told.
    const session = await bookingModel.db.startSession();
    try {
      const ids = await schedule.confirmedUserIds(
        new Types.ObjectId(flightId),
        session,
      );
      expect(ids.map(String)).toEqual([user.toString()]);

      // FLT-05: a new schedule reaches the booking's own copy of the times
      const before = await bookingModel.findById(bookingId).lean();
      const later = (date: Date) => new Date(date.getTime() + 86_400_000);
      const moved = {
        departureTime: later(before!.segments[0].departureTime),
        arrivalTime: later(before!.segments[0].arrivalTime),
      };
      await schedule.rescheduleBookings(
        new Types.ObjectId(flightId),
        moved,
        session,
      );
      const after = await bookingModel.findById(bookingId).lean();
      expect(after!.segments[0]).toMatchObject(moved);
      expect(after!.departureTime).toEqual(moved.departureTime);
    } finally {
      await session.endSession();
    }

    // FLT-26: cancelling frees the booked seats on the flight.
    await mine.cancel(user.toString(), bookingId);
    expect(await cabin()).toMatchObject({ bookedSeats: 0, heldSeats: 0 });
  });

  it('an expired hold cannot be paid and gives its seats back', async () => {
    const held = await hold(1, 0);
    expect(await cabin()).toMatchObject({ heldSeats: 1 });

    // A hold still running is not expired by payments.
    await payments.expireBookingHold(held.id);
    expect((await payments.getBookingExpirationState(held.id))!.status).toBe(
      'Pending Payment',
    );

    await bookingModel.updateOne(
      { _id: held.id },
      { $set: { holdExpiresAt: new Date(Date.now() - 1000) } },
    );
    const state = await payments.getBookingExpirationState(held.id);
    expect(state!.status).toBe(FlightBookingStatus.EXPIRED);
    expect(await cabin()).toMatchObject({ heldSeats: 0 });
    expect(
      await payments.confirmPaidBookingAtomically(held.id, 'pi_late'),
    ).toBe('expired');
    await expect(
      payments.confirmPaidBooking(held.id, 'pi_late'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('FLT-11: a hold that ran out gives its seats back when flights are read, before any sweep', async () => {
    const held = await hold(1, 0);
    await bookingModel.updateOne(
      { _id: held.id },
      { $set: { holdExpiresAt: new Date(Date.now() - 1000) } },
    );
    expect(await cabin()).toMatchObject({ heldSeats: 1 });
    await schedule.releaseExpiredHolds();
    expect(await cabin()).toMatchObject({ heldSeats: 0 });
  });

  it('the lifecycle sweep refreshes counters of holds that ran out', async () => {
    const held = await hold(1, 0);
    await bookingModel.updateOne(
      { _id: held.id },
      { $set: { holdExpiresAt: new Date(Date.now() - 1000) } },
    );
    expect(await cabin()).toMatchObject({ heldSeats: 1 });
    expect(await bookings.expireStaleHolds()).toBe(1);
    expect(await cabin()).toMatchObject({ heldSeats: 0 });
  });

  it('FLT-06: the airline moderator cancels the flight; bookings, holds and counters follow', async () => {
    const paid = await hold();
    await bookings.submitDetails(user.toString(), {
      bookingId: paid.id,
      passengers,
      acceptPolicies: true,
    });
    await payments.confirmPaidBooking(paid.id, 'pi_test_2');
    const pending = await hold(1, 0);
    expect(await cabin()).toMatchObject({ bookedSeats: 2, heldSeats: 1 });

    // Only the airline's own moderator.
    await expect(
      airlineBookings.cancelFlight(
        new Types.ObjectId().toString(),
        flightId,
        {},
      ),
    ).rejects.toThrow();

    const result = await airlineBookings.cancelFlight(
      moderator.toString(),
      flightId,
      {
        reason: 'Weather',
      },
    );
    expect(result).toMatchObject({
      status: 'Cancelled',
      cancelledBookings: 1,
      releasedHolds: 1,
      refundTotal: 260,
      currency: 'EGP',
    });
    const flight = await flights.findById(flightId).lean().exec();
    expect(flight!.status).toBe('Cancelled');
    expect(await cabin()).toMatchObject({ bookedSeats: 0, heldSeats: 0 });
    expect((await bookingModel.findById(paid.id).lean())!.status).toBe(
      FlightBookingStatus.CANCELLED,
    );
    const expired = await bookingModel.findById(pending.id).lean().exec();
    expect(expired?.status).toBe(FlightBookingStatus.EXPIRED);
    expect(expired!.holdExpiresAt!.getTime()).toBeLessThanOrEqual(Date.now());

    await flights.updateOne(
      { _id: flightId },
      { $set: { status: 'Scheduled' } },
    );
  });

  it('FLT-27: a flight change holds, books and frees seats on both flights', async () => {
    const paid = await hold();
    await bookings.submitDetails(user.toString(), {
      bookingId: paid.id,
      passengers,
      acceptPolicies: true,
    });
    await payments.confirmPaidBooking(paid.id, 'pi_test_3');
    const laterCabin = async () => {
      const f = await flights.findById(laterFlightId).lean().exec();
      const { bookedSeats, heldSeats } = f!.cabins[0];
      return { bookedSeats, heldSeats };
    };
    const change = () =>
      changes.changeFlight(user.toString(), paid.id, {
        leg: ChangeLeg.OUTBOUND,
        newFlightId: laterFlightId,
        acceptPolicies: true,
      });

    // Dearer: 2 x 50 + infant 5 more = 105 EGP to pay; seats held meanwhile.
    const pending = await change();
    expect(pending).toMatchObject({
      result: 'awaiting_payment',
      amountDue: 105,
    });
    expect(await laterCabin()).toEqual({ bookedSeats: 0, heldSeats: 2 });

    // Payment abandoned.
    expect(await changes.releaseChange(paid.id)).toBe(true);
    expect(await laterCabin()).toEqual({ bookedSeats: 0, heldSeats: 0 });

    // Payment never made: the sweep drops the change hold.
    await change();
    await bookingModel.updateOne(
      { _id: paid.id },
      { $set: { 'pendingChange.expiresAt': new Date(Date.now() - 1000) } },
    );
    await bookings.expireStaleHolds();
    expect(await laterCabin()).toEqual({ bookedSeats: 0, heldSeats: 0 });
    expect((await bookingModel.findById(paid.id).lean())!.pendingChange).toBe(
      null,
    );

    // Paid: the old flight's seats are free, the new flight's are booked.
    await change();
    await changes.confirmChangePayment(paid.id, 'pi_change_1');
    expect(await cabin()).toMatchObject({ bookedSeats: 0, heldSeats: 0 });
    expect(await laterCabin()).toEqual({ bookedSeats: 2, heldSeats: 0 });
  });

  it('FLT-28: two bookings racing for one seat, only one gets it; a flight change frees it', async () => {
    const book = async (who: Types.ObjectId, passenger: number) => {
      const held = await bookings.createHold(who.toString(), {
        segments: [{ flightId, cabinClass: CabinClass.ECONOMY }],
        passengers: { adults: 1, children: 0, infants: 0 },
      });
      await bookings.submitDetails(who.toString(), {
        bookingId: held.id,
        passengers: [passengers[passenger]],
        acceptPolicies: true,
      });
      await payments.confirmPaidBooking(held.id, `pi_seat_${held.id}`);
      return held.id;
    };
    const mona = await book(user, 0);
    const omar = await book(otherUser, 1);
    const pick = (who: Types.ObjectId, id: string, seat: string) =>
      seatPicker.selectSeats(who.toString(), id, {
        leg: ChangeLeg.OUTBOUND,
        seats: [{ passengerIndex: 0, seat }],
      });

    // Real transactions under the cabin lock: one wins, the other gets 409.
    const results = await Promise.allSettled([
      pick(user, mona, '1A'),
      pick(otherUser, omar, '1A'),
    ]);
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toBeInstanceOf(ConflictException);
    const stored = await bookingModel.find({}).lean().exec();
    expect(stored.flatMap((b) => b.segments[0].seatAssignments ?? [])).toEqual([
      { passengerIndex: 0, seat: '1A' },
    ]);

    // The winner changes flight: the seat goes with the old flight.
    const [winner, winnerId, loser, loserId] =
      results[0].status === 'fulfilled'
        ? [user, mona, otherUser, omar]
        : [otherUser, omar, user, mona];
    await changes.changeFlight(winner.toString(), winnerId, {
      leg: ChangeLeg.OUTBOUND,
      newFlightId: laterFlightId,
      acceptPolicies: true,
    });
    await changes.confirmChangePayment(winnerId, 'pi_seat_change');
    const moved = await bookingModel.findById(winnerId).lean().exec();
    expect(moved!.segments[0].flightNumber).toBe('MS801');
    expect(moved!.segments[0].seatAssignments ?? []).toEqual([]);
    await expect(pick(loser, loserId, '1A')).resolves.toMatchObject({
      seats: [{ passengerIndex: 0, seat: '1A' }],
    });
  });

  it('ACC-15: deactivation blocks checkout, retries and a late successful charge', async () => {
    const held = await hold(1, 0);
    await bookings.submitDetails(user.toString(), {
      bookingId: held.id,
      passengers: [passengers[0]],
      acceptPolicies: true,
    });
    await payments.getPayableBooking(held.id, user.toString(), true);
    const airlines = moduleRef.get<Model<Airline>>(getModelToken(Airline.name));
    const airlineId = (await flights.findById(flightId).orFail()).airlineId;
    await airlines.updateOne({ _id: airlineId }, { $set: { isActive: false } });
    try {
      for (const lock of [false, true]) {
        await expect(
          payments.getPayableBooking(held.id, user.toString(), lock),
        ).rejects.toThrow(/inactive/i);
      }
      await expect(
        payments.confirmPaidBookingAtomically(held.id, 'pi_inactive'),
      ).resolves.toBe('expired');
      expect(await cabin()).toMatchObject({ bookedSeats: 0, heldSeats: 0 });
    } finally {
      await airlines.updateOne(
        { _id: airlineId },
        { $set: { isActive: true } },
      );
    }
  });

  it.each([false, true])(
    'FLT-05: protects both legs from incompatible edits (paid=%s)',
    async (paid) => {
      const outbound = await flights.findById(flightId).orFail();
      const back = await flights.create({
        airlineId: outbound.airlineId,
        flightNumber: paid ? 'MS902' : 'MS903',
        departureAirport: 'CDG',
        arrivalAirport: 'CAI',
        departureTimeUtc: new Date(departure.getTime() + 8 * 3600_000),
        arrivalTimeUtc: new Date(departure.getTime() + 13 * 3600_000),
        departureLocalDate: departure.toISOString().slice(0, 10),
        cabins: outbound.cabins,
      });
      const held = await bookings.createHold(user.toString(), {
        segments: [flightId, back._id.toString()].map((id) => ({
          flightId: id,
          cabinClass: CabinClass.ECONOMY,
        })),
        passengers: { adults: 1, children: 0, infants: 0 },
      });
      if (paid) {
        await bookings.submitDetails(user.toString(), {
          bookingId: held.id,
          passengers: [passengers[0]],
          acceptPolicies: true,
        });
        await bookings.confirmPayment(held.id, 'pi_before_schedule_edit');
      }
      const edit = (
        id: Types.ObjectId,
        departureTime: Date,
        arrivalTime: Date,
      ) =>
        bookingModel.db.transaction((session) =>
          schedule.rescheduleBookings(
            id,
            { departureTime, arrivalTime },
            session,
          ),
        );
      await expect(
        edit(outbound._id, departure, back.departureTimeUtc),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        edit(back._id, departure, back.arrivalTimeUtc),
      ).rejects.toBeInstanceOf(ConflictException);
      if (!paid) {
        await bookingModel.updateOne(
          { _id: held.id },
          { holdExpiresAt: new Date(0) },
        );
        await expect(
          edit(outbound._id, departure, back.departureTimeUtc),
        ).resolves.toBeUndefined();
      }
    },
  );

  it('a cancelled flight or a deactivated airline is not bookable', async () => {
    await flights.updateOne(
      { _id: flightId },
      { $set: { status: 'Cancelled' } },
    );
    expect((await catalog.findFlightForBooking(flightId))!.bookable).toBe(
      false,
    );
    await expect(hold(1, 0)).rejects.toBeInstanceOf(ConflictException);
    await flights.updateOne(
      { _id: flightId },
      { $set: { status: 'Scheduled' } },
    );
  });
});
