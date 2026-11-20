import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AccountActivityModule } from '../account-activity/account-activity.module';
import { AuthModule } from '../auth/auth.module';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { HotelBooking } from '../hotel-bookings/schemas/hotel-booking.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { UsersModule } from '../users/users.module';
import { BookingPoliciesModule } from './booking-policies.module';
import type { BookingPoliciesView } from './dto/booking-policies.dto';

const view = (res: request.Response) => res.body as BookingPoliciesView;

describe('Provider policies before payment (PAY-02)', () => {
  jest.setTimeout(30_000);

  let mongo: MongoMemoryServer;
  let app: INestApplication<App>;
  let users: Model<User>;
  let hotels: Model<Hotel>;
  let hotelBookings: Model<HotelBooking>;
  let flightBookings: Model<FlightBooking>;
  let cookie: string;
  let userId: Types.ObjectId;

  const password = 'Travels123';
  const policyVersion = new Date('2026-11-01T09:30:00.000Z');

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        MongooseModule.forRoot(mongo.getUri()),
        AccountActivityModule,
        AuthModule,
        UsersModule,
        BookingPoliciesModule,
      ],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({ JWT_SECRET: 'test-only-booking-policies-secret' }),
      )
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    users = app.get(getModelToken(User.name));
    hotels = app.get(getModelToken(Hotel.name));
    hotelBookings = app.get(getModelToken(HotelBooking.name));
    flightBookings = app.get(getModelToken(FlightBooking.name));

    cookie = await loginAs('traveller@example.test');
    userId = (await users.findOne({ email: 'traveller@example.test' }))!._id;
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await hotels.collection.deleteMany({});
    await hotelBookings.collection.deleteMany({});
    await flightBookings.collection.deleteMany({});
  });

  const http = () => request(app.getHttpServer());

  async function loginAs(email: string) {
    await users.create({
      name: 'Test Traveller',
      email,
      passwordHash: await bcrypt.hash(password, 4),
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      termsAccepted: true,
      privacyAccepted: true,
    });
    const res = await http()
      .post('/api/auth/login')
      .send({ email, password })
      .expect(201);
    return (res.headers['set-cookie'] as unknown as string[])
      .find((value) => value.startsWith('access_token='))!
      .split(';')[0];
  }

  async function hotelBooking(overrides: Record<string, unknown> = {}) {
    const hotelId = new Types.ObjectId();
    await hotels.collection.insertOne({
      _id: hotelId,
      name: 'Nile View',
      policy: {
        checkInTime: '15:00',
        checkOutTime: '12:00',
        cancellationTiers: [
          { daysBeforeCheckIn: 7, refundPercentage: 100 },
          { daysBeforeCheckIn: 2, refundPercentage: 50 },
        ],
        updatedAt: policyVersion,
      },
    });
    const _id = new Types.ObjectId();
    await hotelBookings.collection.insertOne({
      _id,
      userId,
      hotelId,
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 10 * 60_000),
      policiesAcceptedAt: null,
      acceptedPolicyUpdatedAt: null,
      totalPrice: 200,
      ...overrides,
    });
    return { id: _id.toString(), hotelId };
  }

  async function flightBooking(overrides: Record<string, unknown> = {}) {
    const _id = new Types.ObjectId();
    await flightBookings.collection.insertOne({
      _id,
      userId,
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 10 * 60_000),
      paymentStartedAt: null,
      policiesAcceptedAt: null,
      segments: [
        {
          flightNumber: 'EA101',
          airlineName: 'Example Air',
          baggage: {
            includedBags: 1,
            maxKgPerBag: 23,
            extraBagPrice: 50,
            maxExtraBags: 2,
          },
          cancellationTiers: [
            { hoursBeforeDeparture: 48, refundPercentage: 80 },
          ],
        },
      ],
      ...overrides,
    });
    return _id.toString();
  }

  const policiesOf = (type: string, id: string, as = cookie) =>
    http().get(`/api/bookings/${type}/${id}/policies`).set('Cookie', as);
  const accept = (
    type: string,
    id: string,
    body: Record<string, unknown> = {},
    as = cookie,
  ) =>
    http()
      .post(`/api/bookings/${type}/${id}/accept-policies`)
      .set('Cookie', as)
      .send(body);

  it('shows the hotel policy, then records its acceptance with a timestamp', async () => {
    const { id } = await hotelBooking();

    const before = await policiesOf('hotel', id).expect(200);
    expect(before.body).toMatchObject({
      bookingType: 'hotel',
      bookingId: id,
      status: 'Pending Payment',
      hotelPolicy: {
        checkInTime: '15:00',
        checkOutTime: '12:00',
        cancellationTiers: [
          { daysBeforeCheckIn: 7, refundPercentage: 100 },
          { daysBeforeCheckIn: 2, refundPercentage: 50 },
        ],
      },
      policyVersion: policyVersion.toISOString(),
      accepted: false,
      acceptedAt: null,
      canAccept: true,
    });

    const started = Date.now();
    const after = await accept('hotel', id, {
      policyVersion: view(before).policyVersion,
    }).expect(200);
    expect(view(after).accepted).toBe(true);

    // Stored the way payment (PAY-01) checks it.
    const stored = await hotelBookings.findById(id).lean();
    expect(stored!.policiesAcceptedAt!.getTime()).toBeGreaterThanOrEqual(
      started - 5,
    );
    expect(stored!.acceptedPolicyUpdatedAt).toEqual(policyVersion);
  });

  it('refuses a stale hotel policy version and shows a changed policy as not accepted', async () => {
    const { id, hotelId } = await hotelBooking();
    await accept('hotel', id, {
      policyVersion: '2026-10-01T00:00:00.000Z',
    }).expect(409);

    await accept('hotel', id).expect(200);
    await hotels.collection.updateOne(
      { _id: hotelId },
      { $set: { 'policy.updatedAt': new Date('2026-11-02T00:00:00.000Z') } },
    );
    const changed = await policiesOf('hotel', id).expect(200);
    expect(view(changed).accepted).toBe(false);
    expect(view(changed).acceptedAt).not.toBeNull();

    await accept('hotel', id).expect(200);
    expect(view(await policiesOf('hotel', id)).accepted).toBe(true);
  });

  it('shows and accepts the airline policies of a flight booking', async () => {
    const id = await flightBooking();

    const before = await policiesOf('flight', id).expect(200);
    expect(before.body).toMatchObject({
      bookingType: 'flight',
      flightPolicies: [
        {
          flightNumber: 'EA101',
          airlineName: 'Example Air',
          baggage: { includedBags: 1, maxKgPerBag: 23 },
          cancellationTiers: [
            { hoursBeforeDeparture: 48, refundPercentage: 80 },
          ],
        },
      ],
      policyVersion: null,
      accepted: false,
      canAccept: true,
    });

    await accept('flight', id).expect(200);
    const stored = await flightBookings.findById(id).lean();
    expect(stored!.policiesAcceptedAt).toBeInstanceOf(Date);
    expect(view(await policiesOf('flight', id)).accepted).toBe(true);
  });

  it('only accepts while the booking awaits payment with an active hold', async () => {
    const expired = await hotelBooking({
      holdExpiresAt: new Date(Date.now() - 1000),
    });
    expect(view(await policiesOf('hotel', expired.id)).canAccept).toBe(false);
    await accept('hotel', expired.id).expect(409);

    const confirmed = await hotelBooking({ status: 'Confirmed' });
    await accept('hotel', confirmed.id).expect(409);

    const paying = await flightBooking({ paymentStartedAt: new Date() });
    await accept('flight', paying).expect(409);

    const cancelled = await flightBooking({ status: 'Cancelled' });
    await accept('flight', cancelled).expect(409);
    expect(
      (await flightBookings.findById(cancelled).lean())!.policiesAcceptedAt,
    ).toBeNull();
  });

  it("hides other travellers' bookings and checks the path", async () => {
    const { id } = await hotelBooking();
    const other = await loginAs('other@example.test');

    await policiesOf('hotel', id, other).expect(404);
    await accept('hotel', id, {}, other).expect(404);
    // A hotel booking id is not a flight booking.
    await policiesOf('flight', id).expect(404);

    await policiesOf('car', id).expect(400);
    await policiesOf('hotel', 'not-an-id').expect(400);
    await http().get(`/api/bookings/hotel/${id}/policies`).expect(401);
  });
});
