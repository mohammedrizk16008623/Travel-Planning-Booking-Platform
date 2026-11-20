import { ConflictException, ForbiddenException } from '@nestjs/common';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import type {
  Collection as MongoCollection,
  Document,
  Filter,
  UpdateFilter,
} from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { FlightBookingStatus } from '../flight-bookings/flight-bookings.constants';
import {
  FlightBooking,
  FlightBookingSchema,
} from '../flight-bookings/schemas/flight-booking.schema';
import { HotelBookingStatus } from '../hotel-bookings/hotel-bookings.constants';
import {
  HotelBooking,
  HotelBookingSchema,
} from '../hotel-bookings/schemas/hotel-booking.schema';
import {
  AccountDeactivationService,
  BOOKINGS_BLOCK_DEACTIVATION,
} from './account-deactivation.service';
import { User, UserRole, UserSchema, UserStatus } from './schemas/user.schema';

/** ACC-12 against a real in-memory MongoDB. */
describe('Account deactivation (ACC-12, MongoDB)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: AccountDeactivationService;
  let connection: Connection;

  const DAY = 24 * 3600 * 1000;
  const users = () => connection.collection('users');
  const flights = () => connection.collection('flightbookings');
  const hotels = () => connection.collection('hotelbookings');

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: User.name, schema: UserSchema },
          { name: FlightBooking.name, schema: FlightBookingSchema },
          { name: HotelBooking.name, schema: HotelBookingSchema },
        ]),
      ],
      providers: [
        AccountDeactivationService,
        { provide: AccountActivityService, useValue: { record: jest.fn() } },
      ],
    }).compile();
    service = moduleRef.get(AccountDeactivationService);
    connection = moduleRef.get(getConnectionToken());
  });

  afterAll(async () => {
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      users().deleteMany({}),
      flights().deleteMany({}),
      hotels().deleteMany({}),
    ]);
  });

  async function createUser(role = UserRole.USER) {
    const _id = new Types.ObjectId();
    await users().insertOne({
      _id,
      name: 'Mona',
      email: `${_id.toString()}@example.com`,
      passwordHash: await bcrypt.hash('Password123', 4),
      role,
      status: UserStatus.ACTIVE,
      termsAccepted: true,
      privacyAccepted: true,
      activeSessionId: 'sid-1',
      refreshTokenHash: 'hash',
      lastSessionActivity: new Date(),
    });
    return _id;
  }

  const statusOf = async (id: Types.ObjectId) =>
    (await users().findOne({ _id: id }))!;

  it('deactivates the account and ends its session', async () => {
    const id = await createUser();

    await expect(
      service.deactivate(id.toString(), 'Password123'),
    ).resolves.toEqual({ message: 'Your account has been deactivated' });

    const user = await statusOf(id);
    expect(user.status).toBe(UserStatus.DEACTIVATED);
    expect(user.activeSessionId).toBeNull();
    expect(user.refreshTokenHash).toBeNull();
  });

  it('a wrong password changes nothing', async () => {
    const id = await createUser();

    await expect(
      service.deactivate(id.toString(), 'Wrong12345'),
    ).rejects.toThrow(ForbiddenException);
    expect((await statusOf(id)).status).toBe(UserStatus.ACTIVE);
  });

  it.each([UserRole.ADMIN, UserRole.HOTEL_MODERATOR])(
    'a %s account cannot deactivate itself',
    async (role) => {
      const id = await createUser(role);

      await expect(
        service.deactivate(id.toString(), 'Password123'),
      ).rejects.toThrow('Only registered users');
      expect((await statusOf(id)).status).toBe(UserStatus.ACTIVE);
    },
  );

  describe('blocked while bookings are upcoming', () => {
    const blockers: [string, (u: Types.ObjectId) => Promise<unknown>][] = [
      [
        'a Confirmed flight that has not landed',
        (userId) =>
          flights().insertOne({
            userId,
            status: FlightBookingStatus.CONFIRMED,
            departureTime: new Date(Date.now() + DAY),
            arrivalTime: new Date(Date.now() + DAY + 3600 * 1000),
          }),
      ],
      [
        'a Confirmed hotel stay that has not ended',
        (userId) =>
          hotels().insertOne({
            userId,
            status: HotelBookingStatus.CONFIRMED,
            checkInDate: new Date(Date.now() - DAY),
            checkOutDate: new Date(Date.now() + DAY),
          }),
      ],
      [
        'a flight awaiting payment',
        (userId) =>
          flights().insertOne({
            userId,
            status: FlightBookingStatus.PENDING_PAYMENT,
            holdExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
            arrivalTime: new Date(Date.now() + DAY),
          }),
      ],
      [
        'a hotel stay awaiting payment',
        (userId) =>
          hotels().insertOne({
            userId,
            status: HotelBookingStatus.PENDING_PAYMENT,
            holdExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
            checkOutDate: new Date(Date.now() + DAY),
          }),
      ],
    ];

    it.each(blockers)('%s blocks it (409)', async (_label, insert) => {
      const id = await createUser();
      await insert(id);

      const error = await service
        .deactivate(id.toString(), 'Password123')
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as Error).message).toBe(BOOKINGS_BLOCK_DEACTIVATION);
      expect((await statusOf(id)).status).toBe(UserStatus.ACTIVE);
    });
  });

  it('past, cancelled, expired and other users bookings do not block', async () => {
    const id = await createUser();
    const other = new Types.ObjectId();
    await flights().insertMany([
      {
        userId: id,
        status: FlightBookingStatus.CONFIRMED,
        arrivalTime: new Date(Date.now() - DAY),
      },
      {
        userId: id,
        status: FlightBookingStatus.CANCELLED,
        arrivalTime: new Date(Date.now() + DAY),
      },
      {
        userId: id,
        status: FlightBookingStatus.PENDING_PAYMENT,
        holdExpiresAt: new Date(Date.now() - 60 * 1000),
      },
      {
        userId: other,
        status: FlightBookingStatus.CONFIRMED,
        arrivalTime: new Date(Date.now() + DAY),
      },
    ]);
    await hotels().insertMany([
      {
        userId: id,
        status: HotelBookingStatus.COMPLETED,
        checkOutDate: new Date(Date.now() - DAY),
      },
      {
        userId: id,
        status: HotelBookingStatus.EXPIRED,
        checkOutDate: new Date(Date.now() + DAY),
      },
    ]);

    await service.deactivate(id.toString(), 'Password123');
    expect((await statusOf(id)).status).toBe(UserStatus.DEACTIVATED);
  });

  it('a booking that appears right after the check undoes the deactivation', async () => {
    const id = await createUser();
    const userCollection = users() as unknown as MongoCollection<Document>;
    // Simulate a hold created between the first check and the update.
    const spy = jest
      .spyOn(connection.models[User.name], 'updateOne')
      .mockImplementationOnce(((
        filter: Filter<Document>,
        update: UpdateFilter<Document>,
      ) => {
        const run = async () => {
          await hotels().insertOne({
            userId: id,
            status: HotelBookingStatus.PENDING_PAYMENT,
            holdExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
          });
          return userCollection.updateOne(filter, update);
        };
        return run();
      }) as never);

    await expect(
      service.deactivate(id.toString(), 'Password123'),
    ).rejects.toThrow(BOOKINGS_BLOCK_DEACTIVATION);
    spy.mockRestore();

    expect((await statusOf(id)).status).toBe(UserStatus.ACTIVE);
  });

  it('a deactivated account cannot deactivate again', async () => {
    const id = await createUser();
    await service.deactivate(id.toString(), 'Password123');

    await expect(
      service.deactivate(id.toString(), 'Password123'),
    ).rejects.toThrow('inactive');
  });
});
