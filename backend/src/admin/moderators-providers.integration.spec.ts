import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { Airline, AirlineSchema } from '../airlines/schemas/airline.schema';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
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
import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
import { NotificationsService } from '../notifications/notifications.service';
import {
  Notification,
  NotificationSchema,
} from '../notifications/schemas/notification.schema';
import {
  User,
  UserRole,
  UserSchema,
  UserStatus,
} from '../users/schemas/user.schema';
import { AdminNamesService } from './admin-names.service';
import { AuditLogsService } from './audit-logs.service';
import { ModeratorsController } from './moderators.controller';
import { ModeratorsService } from './moderators.service';
import { ProvidersController } from './providers.controller';
import { ProvidersService } from './providers.service';
import { AuditLog, AuditLogSchema } from './schemas/audit-log.schema';

/**
 * ACC-13 (create hotel and airline moderators) and ACC-15 (deactivate and
 * reactivate providers) over HTTP, with the real guards, services and an
 * in-memory MongoDB replica set (moderator creation uses a transaction).
 */
describe('Admin: moderators and providers (ACC-13, ACC-15, MongoDB)', () => {
  let mongo: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let app: INestApplication<App>;
  let connection: Connection;
  let jwt: JwtService;

  const DAY = 24 * 3600 * 1000;
  const col = (name: string) => connection.collection(name);
  const adminId = new Types.ObjectId();
  const travellerId = new Types.ObjectId();

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: 'test-secret' }),
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: User.name, schema: UserSchema },
          { name: Hotel.name, schema: HotelSchema },
          { name: Airline.name, schema: AirlineSchema },
          { name: HotelBooking.name, schema: HotelBookingSchema },
          { name: FlightBooking.name, schema: FlightBookingSchema },
          { name: AuditLog.name, schema: AuditLogSchema },
          { name: Notification.name, schema: NotificationSchema },
        ]),
      ],
      controllers: [ModeratorsController, ProvidersController],
      providers: [
        AuthService,
        { provide: AccountActivityService, useValue: { record: jest.fn() } },
        {
          provide: EmailVerificationService,
          useValue: { createChallenge: () => undefined },
        },
        JwtAuthGuard,
        RolesGuard,
        AdminNamesService,
        AuditLogsService,
        NotificationsService,
        ModeratorsService,
        ProvidersService,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    // Same global setup as src/main.ts.
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    await app.init();
    connection = moduleRef.get(getConnectionToken());
    jwt = moduleRef.get(JwtService);
    // Unique indexes (email, airline code) exist before the tests run.
    await Promise.all(
      Object.values(connection.models).map((m) => m.syncIndexes()),
    );
  });

  afterAll(async () => {
    await app.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all(
      [
        'users',
        'hotels',
        'airlines',
        'hotelbookings',
        'flightbookings',
        'audit_logs',
        'notifications',
      ].map((name) => col(name).deleteMany({})),
    );
    for (const [_id, role] of [
      [adminId, UserRole.ADMIN],
      [travellerId, UserRole.USER],
    ] as const) {
      await col('users').insertOne({
        _id,
        name: role,
        email: `${role}@example.com`,
        passwordHash: 'x',
        role,
        status: UserStatus.ACTIVE,
        termsAccepted: true,
        privacyAccepted: true,
        activeSessionId: `sid-${role}`,
        refreshTokenHash: 'hash',
        lastSessionActivity: new Date(),
      });
    }
  });

  const cookieFor = async (id: Types.ObjectId, role: UserRole) =>
    `access_token=${await jwt.signAsync({
      sub: id.toString(),
      role,
      type: 'access',
      sid: `sid-${role}`,
    })}`;
  const asAdmin = () => cookieFor(adminId, UserRole.ADMIN);
  const http = () => request(app.getHttpServer());

  async function createHotel(extra: Record<string, unknown> = {}) {
    const _id = new Types.ObjectId();
    await col('hotels').insertOne({
      _id,
      name: 'Nile View',
      moderatorId: null,
      isActive: true,
      ...extra,
    });
    return _id;
  }

  async function createAirline(extra: Record<string, unknown> = {}) {
    const _id = new Types.ObjectId();
    await col('airlines').insertOne({
      _id,
      name: 'Sky Air',
      code: `S${Math.floor(Math.random() * 1e6)}`,
      moderatorId: null,
      isActive: true,
      ...extra,
    });
    return _id;
  }

  describe('POST /api/admin/moderators (ACC-13)', () => {
    const body = (role: UserRole, providerId: Types.ObjectId) => ({
      name: ' Mona ',
      email: 'Mona@Example.com',
      role,
      providerId: providerId.toString(),
      temporaryPassword: 'TempPass123',
    });

    it.each([
      [UserRole.HOTEL_MODERATOR, 'hotels', createHotel],
      [UserRole.AIRLINE_MODERATOR, 'airlines', createAirline],
    ] as const)(
      'creates a %s linked to its provider, with the admin-set password',
      async (role, collection, create) => {
        const providerId = await create();

        const res = await http()
          .post('/api/admin/moderators')
          .set('Cookie', await asAdmin())
          .send(body(role, providerId))
          .expect(201);

        const moderator = (await col('users').findOne({
          email: 'mona@example.com',
        }))!;
        expect(moderator).toMatchObject({
          name: 'Mona',
          role,
          status: UserStatus.ACTIVE,
          mustChangePassword: true,
        });
        await expect(
          bcrypt.compare('TempPass123', moderator.passwordHash as string),
        ).resolves.toBe(true);
        expect(
          (await col(collection).findOne({ _id: providerId }))!.moderatorId,
        ).toEqual(moderator._id);
        // The password is never echoed back.
        expect(JSON.stringify(res.body)).not.toContain('TempPass123');
        // GEN-07
        expect(
          await col('audit_logs').findOne({ action: 'MODERATOR_CREATED' }),
        ).toMatchObject({ adminId, targetId: moderator._id.toString() });
      },
    );

    it('a provider that already has a moderator: 409, nothing created', async () => {
      const hotelId = await createHotel({ moderatorId: new Types.ObjectId() });

      await http()
        .post('/api/admin/moderators')
        .set('Cookie', await asAdmin())
        .send(body(UserRole.HOTEL_MODERATOR, hotelId))
        .expect(409);
      expect(await col('users').countDocuments()).toBe(2);
    });

    it('a missing provider is 404 (an airline id is not a hotel id)', async () => {
      const airlineId = await createAirline();

      await http()
        .post('/api/admin/moderators')
        .set('Cookie', await asAdmin())
        .send(body(UserRole.HOTEL_MODERATOR, airlineId))
        .expect(404);
    });

    it('an email that is already registered is 409', async () => {
      const hotelId = await createHotel();

      await http()
        .post('/api/admin/moderators')
        .set('Cookie', await asAdmin())
        .send({
          ...body(UserRole.HOTEL_MODERATOR, hotelId),
          email: 'user@example.com',
        })
        .expect(409);
      expect(
        (await col('hotels').findOne({ _id: hotelId }))!.moderatorId,
      ).toBeNull();
    });

    it('two admins assigning the same hotel at once: exactly one moderator', async () => {
      const hotelId = await createHotel();
      const cookie = await asAdmin();

      const results = await Promise.all(
        ['a@example.com', 'b@example.com'].map((email) =>
          http()
            .post('/api/admin/moderators')
            .set('Cookie', cookie)
            .send({ ...body(UserRole.HOTEL_MODERATOR, hotelId), email }),
        ),
      );

      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const moderators = await col('users')
        .find({ role: UserRole.HOTEL_MODERATOR })
        .toArray();
      expect(moderators).toHaveLength(1);
      expect(
        (await col('hotels').findOne({ _id: hotelId }))!.moderatorId,
      ).toEqual(moderators[0]._id);
    });

    it.each([
      ['a weak temporary password', { temporaryPassword: 'short' }],
      ['no temporary password', { temporaryPassword: undefined }],
      ['the admin role', { role: UserRole.ADMIN }],
      ['a malformed provider id', { providerId: 'abc' }],
    ])('rejects %s with 400', async (_label, change) => {
      const hotelId = await createHotel();
      await http()
        .post('/api/admin/moderators')
        .set('Cookie', await asAdmin())
        .send({ ...body(UserRole.HOTEL_MODERATOR, hotelId), ...change })
        .expect(400);
    });

    it('a registered user cannot create moderators (403)', async () => {
      const hotelId = await createHotel();
      await http()
        .post('/api/admin/moderators')
        .set('Cookie', await cookieFor(travellerId, UserRole.USER))
        .send(body(UserRole.HOTEL_MODERATOR, hotelId))
        .expect(403);
    });
  });

  describe('GET /api/admin/providers (ACC-13, ACC-15)', () => {
    const list = async (query = '') => {
      const response = await http()
        .get(`/api/admin/providers${query}`)
        .set('Cookie', await asAdmin());
      return {
        status: response.status,
        body: response.body as {
          data: { name: string }[];
          pagination: Record<string, number>;
        },
      };
    };

    it('lists hotels and airlines by name with their moderators', async () => {
      const moderatorId = new Types.ObjectId();
      await col('users').insertOne({
        _id: moderatorId,
        name: 'Sherif',
        email: 'sherif@example.com',
      });
      const hotelId = await createHotel({ cityId: 'cairo', moderatorId });
      await col('airlines').insertOne({
        name: 'Air Cairo',
        code: 'SM',
        isActive: false,
        moderatorId: null,
      });

      const all = await list();
      expect(all.status).toBe(200);
      expect(all.body.data).toMatchObject([
        {
          type: 'airline',
          name: 'Air Cairo',
          code: 'SM',
          isActive: false,
          moderator: null,
        },
        {
          type: 'hotel',
          id: hotelId.toString(),
          cityId: 'cairo',
          isActive: true,
          moderator: { id: moderatorId.toString(), name: 'Sherif' },
        },
      ]);
      const names = async (query: string) =>
        (await list(query)).body.data.map((row) => row.name);
      expect(await names('?unassigned=true')).toEqual(['Air Cairo']);
      expect(await names('?active=true')).toEqual(['Nile View']);
      expect(await names('?type=hotel')).toEqual(['Nile View']);
      expect(await names('?search=cai')).toEqual(['Air Cairo']);
      expect(await names('?search=.*')).toEqual([]);
    });

    it('pages 10 at a time and rejects bad queries', async () => {
      for (let i = 0; i < 11; i++) await createHotel({ name: `Hotel ${i}` });
      const second = await list('?page=2');
      expect(second.body.data).toHaveLength(1);
      expect(second.body.pagination).toMatchObject({
        total: 11,
        totalPages: 2,
      });
      for (const bad of [
        '?type=car',
        '?page=0',
        '?limit=50',
        '?active=maybe',
        '?extra=1',
      ]) {
        expect((await list(bad)).status).toBe(400);
      }
    });

    it('is for admins only', async () => {
      expect((await http().get('/api/admin/providers')).status).toBe(401);
      const asUser = await cookieFor(travellerId, UserRole.USER);
      const response = await http()
        .get('/api/admin/providers')
        .set('Cookie', asUser);
      expect(response.status).toBe(403);
    });
  });

  describe('PATCH /api/admin/{hotels|airlines}/:id/{deactivate|reactivate} (ACC-15)', () => {
    it('deactivates a hotel, notifies its moderator and travellers with upcoming stays, and logs it', async () => {
      const moderatorId = new Types.ObjectId();
      const hotelId = await createHotel({ moderatorId });
      const pastGuest = new Types.ObjectId();
      await col('hotelbookings').insertMany([
        {
          hotelId,
          userId: travellerId,
          status: HotelBookingStatus.CONFIRMED,
          checkOutDate: new Date(Date.now() + 3 * DAY),
        },
        {
          hotelId,
          userId: pastGuest,
          status: HotelBookingStatus.COMPLETED,
          checkOutDate: new Date(Date.now() - 3 * DAY),
        },
      ]);

      const res = await http()
        .patch(`/api/admin/providers/hotel/${hotelId.toString()}/deactivate`)
        .set('Cookie', await asAdmin())
        .expect(200);

      expect(res.body).toMatchObject({ provider: { isActive: false } });
      expect((await col('hotels').findOne({ _id: hotelId }))!.isActive).toBe(
        false,
      );
      // Confirmed bookings stay valid.
      expect(
        await col('hotelbookings').countDocuments({
          status: HotelBookingStatus.CONFIRMED,
        }),
      ).toBe(1);

      const notified = await col('notifications')
        .find({ type: 'provider_deactivated' })
        .toArray();
      expect(
        notified.map((n) => (n.userId as Types.ObjectId).toString()).sort(),
      ).toEqual([moderatorId.toString(), travellerId.toString()].sort());
      expect(
        await col('audit_logs').findOne({ action: 'PROVIDER_DEACTIVATED' }),
      ).toMatchObject({ targetType: 'Hotel', targetId: hotelId.toString() });
    });

    it('reactivates an airline and notifies travellers with upcoming flights', async () => {
      const airlineId = await createAirline({ isActive: false });
      await col('flightbookings').insertOne({
        userId: travellerId,
        segments: [{ airlineId }],
        status: FlightBookingStatus.CONFIRMED,
        arrivalTime: new Date(Date.now() + DAY),
      });

      await http()
        .patch(
          `/api/admin/providers/airline/${airlineId.toString()}/reactivate`,
        )
        .set('Cookie', await asAdmin())
        .expect(200);

      expect(
        (await col('airlines').findOne({ _id: airlineId }))!.isActive,
      ).toBe(true);
      expect(
        await col('notifications').findOne({ type: 'provider_reactivated' }),
      ).toMatchObject({ userId: travellerId });
      expect(
        await col('audit_logs').findOne({ action: 'PROVIDER_REACTIVATED' }),
      ).toMatchObject({ targetType: 'Airline' });
    });

    it('deactivating twice: the second is 400 and notifies nobody', async () => {
      const hotelId = await createHotel({ moderatorId: new Types.ObjectId() });
      const cookie = await asAdmin();
      const url = `/api/admin/providers/hotel/${hotelId.toString()}/deactivate`;

      await http().patch(url).set('Cookie', cookie).expect(200);
      await http().patch(url).set('Cookie', cookie).expect(400);
      expect(await col('notifications').countDocuments()).toBe(1);
      expect(await col('audit_logs').countDocuments()).toBe(1);
    });

    it('a missing provider is 404; a malformed id or unknown type is 400', async () => {
      const cookie = await asAdmin();
      await http()
        .patch(
          `/api/admin/providers/airline/${new Types.ObjectId().toString()}/deactivate`,
        )
        .set('Cookie', cookie)
        .expect(404);
      await http()
        .patch('/api/admin/providers/hotel/not-an-id/deactivate')
        .set('Cookie', cookie)
        .expect(400);
      await http()
        .patch(
          `/api/admin/providers/flight/${new Types.ObjectId().toString()}/deactivate`,
        )
        .set('Cookie', cookie)
        .expect(400);
    });

    it('requires an admin (401 without login, 403 for a user)', async () => {
      const hotelId = await createHotel();
      const url = `/api/admin/providers/hotel/${hotelId.toString()}/deactivate`;
      await http().patch(url).expect(401);
      await http()
        .patch(url)
        .set('Cookie', await cookieFor(travellerId, UserRole.USER))
        .expect(403);
      expect((await col('hotels').findOne({ _id: hotelId }))!.isActive).toBe(
        true,
      );
    });
  });
});
