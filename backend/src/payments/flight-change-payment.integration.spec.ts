import { ConfigModule } from '@nestjs/config';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';

import { Airline } from '../airlines/schemas/airline.schema';
import { ChangeLeg } from '../flight-bookings/dto/change-flight.dto';
import {
  CabinClass,
  PassengerType,
} from '../flight-bookings/flight-bookings.constants';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightChangeService } from '../flight-bookings/flight-change.service';
import { MyFlightBookingsService } from '../flight-bookings/my-flight-bookings.service';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { Flight } from '../flights/schemas/flight.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
} from '../itineraries/schemas/reference-data.schema';
import { PaymentsModule } from './payments.module';
import { PaymentsService } from './payments.service';
import { BookingRefund } from './refunds/booking-refund.schema';
import { REFUNDS_STRIPE } from './refunds/booking-refunds.service';
import { RefundDetailsService } from './refunds/refund-details.service';
import { BookingType, Payment, PaymentStatus } from './schemas/payment.schema';
import { StripeClient } from './stripe.config';

/** Just enough of Stripe: intents that can be paid or cancelled, and refunds. */
function fakeStripe() {
  const intents = new Map<string, Stripe.PaymentIntent>();
  const refunds: Stripe.Refund[] = [];
  let id = 0;
  const client = {
    paymentIntents: {
      create: (params: Stripe.PaymentIntentCreateParams) => {
        const intent = {
          ...params,
          id: `pi_${++id}`,
          client_secret: `pi_${id}_secret`,
          status: 'requires_payment_method',
        } as unknown as Stripe.PaymentIntent;
        intents.set(intent.id, intent);
        return Promise.resolve(intent);
      },
      retrieve: (intentId: string) => Promise.resolve(intents.get(intentId)),
      cancel: (intentId: string) => {
        const intent = intents.get(intentId)!;
        intent.status = 'canceled';
        return Promise.resolve(intent);
      },
    },
    refunds: {
      create: (params: Stripe.RefundCreateParams) => {
        const refund = {
          ...params,
          id: `re_${++id}`,
          status: 'succeeded',
          currency: 'egp',
        } as unknown as Stripe.Refund;
        refunds.push(refund);
        return Promise.resolve(refund);
      },
      list: (params: { payment_intent: string }) =>
        Promise.resolve({
          data: refunds.filter(
            (refund) => refund.payment_intent === params.payment_intent,
          ),
          has_more: false,
        }),
    },
  };
  return { client, intents, refunds };
}

/**
 * FLT-27 with PAY-01 and PAY-03: paying the fare difference of a dearer
 * flight change. Real modules and database, a fake Stripe.
 */
describe('Paying for a dearer flight change (FLT-27)', () => {
  let mongo: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let payments: PaymentsService;
  let bookings: FlightBookingsService;
  let changes: FlightChangeService;
  let mine: MyFlightBookingsService;
  let airlineId: Types.ObjectId;
  let events = 0;
  let flightNumber = 100;
  const stripe = fakeStripe();
  const user = new Types.ObjectId().toString();

  const model = <T>(name: string) =>
    moduleRef.get<Model<T>>(getModelToken(name), { strict: false });

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    process.env.JWT_SECRET ??= 'flt-27-payment-test-secret';
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        MongooseModule.forRoot(mongo.getUri()),
        PaymentsModule,
      ],
    })
      .overrideProvider(StripeClient)
      .useValue({ client: stripe.client })
      .overrideProvider(REFUNDS_STRIPE)
      .useValue(() => stripe.client)
      .compile();
    await moduleRef.init();

    payments = moduleRef.get(PaymentsService);
    bookings = moduleRef.get(FlightBookingsService, { strict: false });
    changes = moduleRef.get(FlightChangeService, { strict: false });
    mine = moduleRef.get(MyFlightBookingsService, { strict: false });

    for (const name of [Flight.name, FlightBooking.name, Payment.name]) {
      await model(name).createCollection();
      await model(name).syncIndexes();
    }
    const airline = await model<Airline>(Airline.name).create({
      name: 'EgyptAir',
      code: 'MS',
      moderatorId: new Types.ObjectId(),
      cancellationPolicy: {
        tiers: [{ daysBeforeDeparture: 7, refundPercentage: 80 }],
      },
    });
    airlineId = airline._id;
    await model(ITINERARY_CITY_MODEL).create([
      { city_id: 'c-cai', name: 'Cairo', country_code: 'EG' },
      { city_id: 'c-hrg', name: 'Hurghada', country_code: 'EG' },
    ]);
    await model(ITINERARY_AIRPORT_MODEL).create(
      ['CAI', 'HRG'].map((code) => ({
        iata_code: code,
        name: code,
        city_id: `c-${code.toLowerCase()}`,
        country_code: 'EG',
        time_zone: 'Africa/Cairo',
      })),
    );
  }, 120_000);

  afterAll(async () => {
    await moduleRef?.close();
    await mongo?.stop();
  });

  async function flight(price: number, days: number) {
    const departure = new Date(Date.now() + days * 24 * 3600 * 1000);
    const created = await model<Flight>(Flight.name).create({
      airlineId,
      flightNumber: `MS${++flightNumber}`,
      departureAirport: 'CAI',
      arrivalAirport: 'HRG',
      departureTimeUtc: departure,
      arrivalTimeUtc: new Date(departure.getTime() + 3600 * 1000),
      departureLocalDate: departure.toISOString().slice(0, 10),
      cabins: [
        {
          cabinClass: 'Economy',
          totalSeats: 4,
          price,
          freeBaggageAllowance: 1,
          maxWeightPerBagKg: 23,
        },
      ],
    });
    return created._id.toString();
  }

  /** The card is charged and Stripe tells the backend. */
  async function pay(session: { paymentIntentId: string }) {
    const intent = stripe.intents.get(session.paymentIntentId)!;
    intent.status = 'succeeded';
    intent.amount_received = intent.amount;
    return payments.processStripeWebhook({
      id: `evt_${++events}`,
      type: 'payment_intent.succeeded',
      data: { object: intent },
    } as unknown as Stripe.Event);
  }

  async function confirmedBooking(price: number) {
    const held = await bookings.createHold(user, {
      segments: [
        { flightId: await flight(price, 30), cabinClass: CabinClass.ECONOMY },
      ],
      passengers: { adults: 1, children: 0, infants: 0 },
    });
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
    await pay(await payments.createPayment(BookingType.FLIGHT, held.id, user));
    return held.id;
  }

  const moveTo = async (id: string, price: number, days = 32) =>
    changes.changeFlight(user, id, {
      leg: ChangeLeg.OUTBOUND,
      newFlightId: await flight(price, days),
      acceptPolicies: true,
    });
  const payChange = (id: string) =>
    payments.createPayment(BookingType.FLIGHT_CHANGE, id, user);
  const total = async (id: string) =>
    (await mine.getMine(user, id)).price.totalPrice;

  it('charges only the difference, then applies the change once', async () => {
    const id = await confirmedBooking(1000);
    await expect(payChange(id)).rejects.toThrow('no flight change awaiting');

    await moveTo(id, 1600);
    await expect(
      payments.createPayment(
        BookingType.FLIGHT_CHANGE,
        id,
        new Types.ObjectId().toString(),
      ),
    ).rejects.toMatchObject({ status: 404 });
    const session = await payChange(id);
    expect(stripe.intents.get(session.paymentIntentId)).toMatchObject({
      amount: 60000,
      currency: 'egp',
      metadata: { bookingType: 'flight_change', bookingId: id },
    });
    expect(await total(id)).toBe(1000);
    // The page reloaded: the same payment is picked up, not a second one.
    await expect(
      payments.retryPayment(session.paymentId, user),
    ).resolves.toMatchObject({ paymentId: session.paymentId });
    await expect(payChange(id)).resolves.toMatchObject({
      paymentId: session.paymentId,
    });
    expect(await model(Payment.name).countDocuments({ bookingId: id })).toBe(2);

    await pay(session);
    await pay(session);
    const booking = await mine.getMine(user, id);
    expect(booking).toMatchObject({
      status: 'Confirmed',
      pendingChange: null,
      price: { totalPrice: 1600 },
    });
    expect(booking.changes).toHaveLength(1);
    await expect(
      payments.getPaymentForUser(session.paymentId, user),
    ).resolves.toMatchObject({
      status: 'succeeded',
      bookingConfirmationStatus: 'confirmed',
    });
  });

  it('closes the payment of a change the traveller replaced', async () => {
    const id = await confirmedBooking(1000);
    await moveTo(id, 1600);
    const first = await payChange(id);

    // Same price as before, so only the hold tells the two changes apart.
    await moveTo(id, 1600, 33);
    await expect(payments.retryPayment(first.paymentId, user)).rejects.toThrow(
      'details have changed',
    );
    const second = await payChange(id);
    expect(second.paymentId).not.toBe(first.paymentId);
    expect(stripe.intents.get(first.paymentIntentId)?.status).toBe('canceled');

    await pay(second);
    expect(await total(id)).toBe(1600);
  });

  it('refunds a payment that arrives after its change was replaced', async () => {
    const id = await confirmedBooking(1000);
    await moveTo(id, 1600);
    const late = await payChange(id);
    await moveTo(id, 1900, 33);

    await pay(late);
    expect(await total(id)).toBe(1000);
    expect(
      stripe.refunds.filter((r) => r.payment_intent === late.paymentIntentId),
    ).toEqual([expect.objectContaining({ amount: 60000 })]);
    await expect(
      payments.getPaymentForUser(late.paymentId, user),
    ).resolves.toMatchObject({ refundStatus: 'succeeded' });

    // The newer change is still there to be paid, at its own price.
    const next = await payChange(id);
    expect(stripe.intents.get(next.paymentIntentId)?.amount).toBe(90000);
    await pay(next);
    expect(await total(id)).toBe(1900);
  });

  it('a lapsed change is closed, and the booking keeps its flight', async () => {
    const id = await confirmedBooking(1000);
    await moveTo(id, 1600);
    const session = await payChange(id);
    await expect(
      payments.cancelPaymentForExpiredBooking(session.paymentId),
    ).resolves.toBe('not_expired');

    await model(FlightBooking.name).updateOne(
      { _id: id },
      { $set: { 'pendingChange.expiresAt': new Date(Date.now() - 1000) } },
    );
    await expect(
      payments.cancelPaymentForExpiredBooking(session.paymentId),
    ).resolves.toBe('canceled');
    expect(await total(id)).toBe(1000);
  });

  it('cancelling after a paid change refunds both charges as one refund', async () => {
    const id = await confirmedBooking(1000);
    await moveTo(id, 1600);
    const change = await payChange(id);
    await pay(change);
    stripe.refunds.length = 0;

    const { refundAmount } = (await mine.cancel(user, id)).cancellation!;
    expect(refundAmount).toBeGreaterThan(1000);
    const booking = await mine.getMine(user, id);
    expect(booking.cancellation).toMatchObject({ refundStatus: 'Refunded' });

    expect(stripe.refunds).toHaveLength(2);
    expect(stripe.refunds.reduce((sum, r) => sum + r.amount, 0)).toBe(
      refundAmount * 100,
    );
    expect(stripe.refunds[1].payment_intent).toBe(change.paymentIntentId);
    await expect(
      moduleRef
        .get(RefundDetailsService, { strict: false })
        .getForUser(booking.cancellation!.refundId!, user),
    ).resolves.toMatchObject({
      status: 'Refunded',
      reason: 'cancellation',
      amountMinor: refundAmount * 100,
    });
    expect(
      await model(BookingRefund.name).countDocuments({ bookingId: id }),
    ).toBe(2);
  });

  it('can change again, dearer and then cheaper', async () => {
    const id = await confirmedBooking(1000);
    await moveTo(id, 1600);
    await pay(await payChange(id));
    await moveTo(id, 2000, 34);
    await pay(await payChange(id));
    expect(await total(id)).toBe(2000);
    expect(
      await model(Payment.name).countDocuments({
        bookingId: id,
        status: PaymentStatus.SUCCEEDED,
      }),
    ).toBe(3);

    // 1500 back is more than any one of the three charges.
    stripe.refunds.length = 0;
    const cheaper = await moveTo(id, 500, 35);
    expect(cheaper).toMatchObject({ result: 'changed', refundAmount: 1500 });
    expect(stripe.refunds.map((r) => r.amount)).toEqual([100000, 50000]);
    expect((await mine.getMine(user, id)).changes[2]).toMatchObject({
      refundAmount: 1500,
      refundStatus: 'Refunded',
    });
  });
});
