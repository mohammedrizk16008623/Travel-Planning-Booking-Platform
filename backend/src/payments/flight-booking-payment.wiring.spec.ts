import { ConfigModule } from '@nestjs/config';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';

import { Airline } from '../airlines/schemas/airline.schema';
import {
  CabinClass,
  PassengerType,
} from '../flight-bookings/flight-bookings.constants';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { Flight } from '../flights/schemas/flight.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
} from '../itineraries/schemas/reference-data.schema';
import {
  BOOKING_PAYMENT_PROVIDER,
  BookingPaymentProvider,
} from './interfaces/booking-payment.interface';
import { PaymentsModule } from './payments.module';
import { PaymentsService } from './payments.service';
import { BookingType } from './schemas/payment.schema';

/**
 * PAY-01 for flights: the payments module reaches flight bookings (FLT-21)
 * through the same BookingPaymentProvider as hotel bookings. Real modules,
 * in-memory MongoDB replica set (holds run in transactions), no Stripe call.
 */
describe('PAY-01 flight booking payments (wiring)', () => {
  let mongo: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let provider: BookingPaymentProvider;
  let payments: PaymentsService;
  let bookings: FlightBookingsService;
  const user = new Types.ObjectId().toString();
  const otherUser = new Types.ObjectId().toString();
  let flightId: string;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    process.env.JWT_SECRET ??= 'pay-01-flight-test-secret';
    // Never used: no test reaches Stripe.
    process.env.STRIPE_SECRET_KEY ??= 'sk_test_not_a_real_key';
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        MongooseModule.forRoot(mongo.getUri()),
        PaymentsModule,
      ],
    }).compile();
    await moduleRef.init();

    provider = moduleRef.get(BOOKING_PAYMENT_PROVIDER);
    payments = moduleRef.get(PaymentsService);
    bookings = moduleRef.get(FlightBookingsService, { strict: false });

    const model = <T>(name: string) =>
      moduleRef.get<Model<T>>(getModelToken(name), { strict: false });
    await model(Flight.name).createCollection();
    await model(FlightBooking.name).createCollection();
    const airline = await model<Airline>(Airline.name).create({
      name: 'EgyptAir',
      code: 'MS',
      moderatorId: new Types.ObjectId(),
    });
    await model(ITINERARY_CITY_MODEL).create([
      { city_id: 'c-cai', name: 'Cairo', country_code: 'EG' },
      { city_id: 'c-hrg', name: 'Hurghada', country_code: 'EG' },
    ]);
    await model(ITINERARY_AIRPORT_MODEL).create([
      {
        iata_code: 'CAI',
        name: 'Cairo International',
        city_id: 'c-cai',
        country_code: 'EG',
        time_zone: 'Africa/Cairo',
      },
      {
        iata_code: 'HRG',
        name: 'Hurghada International',
        city_id: 'c-hrg',
        country_code: 'EG',
        time_zone: 'Africa/Cairo',
      },
    ]);
    const departure = new Date(Date.now() + 10 * 24 * 3600 * 1000);
    const flight = await model<Flight>(Flight.name).create({
      airlineId: airline._id,
      flightNumber: 'MS101',
      departureAirport: 'CAI',
      arrivalAirport: 'HRG',
      departureTimeUtc: departure,
      arrivalTimeUtc: new Date(departure.getTime() + 3600 * 1000),
      departureLocalDate: departure.toISOString().slice(0, 10),
      cabins: [
        {
          cabinClass: 'Economy',
          totalSeats: 4,
          price: 1250.5,
          freeBaggageAllowance: 1,
          maxWeightPerBagKg: 23,
        },
      ],
    });
    flightId = flight._id.toString();
  }, 120_000);

  afterAll(async () => {
    await moduleRef?.close();
    await mongo?.stop();
  });

  it('a held flight booking is payable once its details and policies are in', async () => {
    const held = await bookings.createHold(user, {
      segments: [{ flightId, cabinClass: CabinClass.ECONOMY }],
      passengers: { adults: 1, children: 0, infants: 0 },
    });

    // Policies not accepted yet: payments refuses, as for hotels.
    await expect(
      payments.validateBookingForPayment(BookingType.FLIGHT, held.id, user),
    ).rejects.toThrow('Booking policies must be accepted');

    await bookings.submitDetails(user, {
      bookingId: held.id,
      passengers: [
        {
          type: PassengerType.ADULT,
          firstName: 'Mona',
          lastName: 'Hassan',
          dateOfBirth: '1995-03-14',
          nationality: 'EG',
          passportNumber: 'A1234567',
          passportExpiry: '2035-01-01',
          extraBags: 0,
        },
      ],
      acceptPolicies: true,
    });
    await expect(
      payments.validateBookingForPayment(BookingType.FLIGHT, held.id, user),
    ).resolves.toBeUndefined();
    expect(
      await provider.getPayableBooking('flight', held.id, user),
    ).toMatchObject({ amountMinor: 125050, currency: 'EGP' });

    // Another user's booking is not found.
    await expect(
      payments.validateBookingForPayment(
        BookingType.FLIGHT,
        held.id,
        otherUser,
      ),
    ).rejects.toThrow('Booking not found');
    expect(await provider.getBookingForUser('flight', held.id, user)).toEqual({
      bookingId: held.id,
      userId: user,
    });

    // The verified Stripe payment confirms it; a webhook retry is harmless.
    expect(
      await provider.confirmPaidBookingAtomically(
        BookingType.FLIGHT,
        held.id,
        'pi_test_1',
      ),
    ).toBe('confirmed');
    expect(
      await provider.confirmPaidBookingAtomically(
        BookingType.FLIGHT,
        held.id,
        'pi_test_1',
      ),
    ).toBe('confirmed');
    expect(
      await provider.getBookingExpirationState('flight', held.id),
    ).toMatchObject({ status: 'Confirmed' });
  });

  it('an expired flight hold is released and reported as expired', async () => {
    const held = await bookings.createHold(user, {
      segments: [{ flightId, cabinClass: CabinClass.ECONOMY }],
      passengers: { adults: 1, children: 0, infants: 0 },
    });
    await moduleRef
      .get<Model<unknown>>(getModelToken(FlightBooking.name), { strict: false })
      .updateOne(
        { _id: held.id },
        { $set: { holdExpiresAt: new Date(Date.now() - 1000) } },
      );

    expect(
      await provider.getBookingExpirationState('flight', held.id),
    ).toMatchObject({ status: 'Expired' });
    // A payment that arrives too late must be refunded by payments.
    expect(
      await provider.confirmPaidBookingAtomically(
        BookingType.FLIGHT,
        held.id,
        'pi_test_late',
      ),
    ).toBe('expired');
  });
});
