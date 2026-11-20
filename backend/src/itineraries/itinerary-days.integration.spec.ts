import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Error as MongooseError, model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ItinerariesController } from './itineraries.controller';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { ItineraryDaysController } from './itinerary-days.controller';
import { ItineraryDaysService } from './itinerary-days.service';
import {
  Itinerary,
  ItineraryDocument,
  ItinerarySchema,
} from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/**
 * Days endpoints over HTTP with every real layer (guards, ValidationPipe,
 * both controllers, both REAL services) and real in-memory Mongoose
 * documents. Only database reads and `save()` are faked.
 */
const TestItinerary = model<Itinerary>(
  'ItineraryDaysIntegrationSpec',
  ItinerarySchema,
);

const CITIES: Record<string, object> = {
  cairo: { city_id: 'cairo', name: 'Cairo', country_code: 'EG' },
  paris: { city_id: 'paris', name: 'Paris', country_code: 'FR' },
};

interface DetailResponse {
  days: { id: string; dayNumber: number; date: string; cityId: string }[];
}

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('Itinerary days (HTTP, real services)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let itinerary: ItineraryDocument;
  let save: jest.SpyInstance;
  const userId = new Types.ObjectId().toString();

  const itineraryModel = { findOne: jest.fn() };
  const cityModel = {
    findOne: jest.fn((filter: { city_id: string }) =>
      mockQuery(CITIES[filter.city_id] ?? null),
    ),
  };
  const userModel = {
    findById: jest.fn(() =>
      mockQuery({
        _id: new Types.ObjectId(userId),
        name: 'Yassin',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        activeSessionId: 'test-session-id',
      }),
    ),

    updateOne: jest.fn(() =>
      Promise.resolve({
        acknowledged: true,
        matchedCount: 1,
        modifiedCount: 1,
      }),
    ),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ItinerariesController, ItineraryDaysController],
      providers: [
        ItinerariesService,
        ItineraryDaysService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: cityModel },
        {
          provide: `${Activity.name}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        {
          provide: `${BudgetEntry.name}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        {
          provide: `${TransportCost.name}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        { provide: getConnectionToken(), useValue: fakeConnection() },
        {
          provide: ItineraryCascadeService,
          useValue: {
            deleteForDay: jest.fn(() => Promise.resolve([])),
            deleteForItinerary: jest.fn(() => Promise.resolve([])),
            removeFiles: jest.fn(() => Promise.resolve()),
          },
        },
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
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    itinerary = TestItinerary.hydrate({
      _id: new Types.ObjectId(),
      __v: 0,
      ownerId: new Types.ObjectId(userId),
      title: 'Trip',
      countries: ['EG', 'FR'],
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      visibility: 'private',
      isHidden: false,
      days: ['cairo', 'cairo', 'paris'].map((cityId) => ({
        _id: new Types.ObjectId(),
        cityId,
        notes: '',
      })),
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    save = jest.spyOn(itinerary, 'save').mockResolvedValue(itinerary);
    itineraryModel.findOne.mockReturnValue(mockQuery(itinerary));
  });

  const cookie = () =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'y@x.com',
      role: 'user',
      type: 'access',
      sid: 'test-session-id',
    })}`;
  const daysUrl = () => `/api/itineraries/${itinerary._id.toString()}/days`;
  const dayId = (i: number) => itinerary.days[i]._id.toString();
  const http = () => request(app.getHttpServer());

  it('PATCH /days/reorder reaches the reorder handler, not :dayId', async () => {
    const lastId = dayId(2);
    const res = await http()
      .patch(`${daysUrl()}/reorder`)
      .set('Cookie', cookie())
      .send({ dayId: lastId, newPosition: 1 })
      .expect(200);

    const body = res.body as DetailResponse;
    expect(body.days[0]).toMatchObject({ id: lastId, dayNumber: 1 });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('POST adds a day (201) with a lower-cased, trimmed city id', async () => {
    const res = await http()
      .post(daysUrl())
      .set('Cookie', cookie())
      .send({ cityId: '  Paris ', notes: ' last ' })
      .expect(201);

    const body = res.body as DetailResponse;
    expect(body.days[3]).toMatchObject({
      dayNumber: 4,
      date: '2026-12-04',
      cityId: 'paris',
    });
  });

  it.each([
    ['missing cityId', {}],
    ['null cityId', { cityId: null }],
    ['empty cityId', { cityId: '  ' }],
    ['null notes', { cityId: 'cairo', notes: null }],
    ['numeric notes', { cityId: 'cairo', notes: 5 }],
    ['notes over 1000 chars', { cityId: 'cairo', notes: 'a'.repeat(1001) }],
    ['position 0', { cityId: 'cairo', position: 0 }],
    ['fractional position', { cityId: 'cairo', position: 1.5 }],
    ['string position', { cityId: 'cairo', position: '2' }],
    ['null position', { cityId: 'cairo', position: null }],
    ['unknown field', { cityId: 'cairo', dayNumber: 3 }],
  ])('POST rejects %s with 400', async (_label, body) => {
    await http().post(daysUrl()).set('Cookie', cookie()).send(body).expect(400);
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['missing dayId', { newPosition: 1 }],
    ['malformed dayId', { dayId: 'abc', newPosition: 1 }],
    [
      'null newPosition',
      { dayId: new Types.ObjectId().toString(), newPosition: null },
    ],
    [
      'newPosition 0',
      { dayId: new Types.ObjectId().toString(), newPosition: 0 },
    ],
  ])('PATCH /reorder rejects %s with 400', async (_label, body) => {
    await http()
      .patch(`${daysUrl()}/reorder`)
      .set('Cookie', cookie())
      .send(body)
      .expect(400);
    expect(save).not.toHaveBeenCalled();
  });

  it('PATCH /days/:dayId rejects a malformed day id with 400', async () => {
    await http()
      .patch(`${daysUrl()}/not-an-id`)
      .set('Cookie', cookie())
      .send({ notes: 'x' })
      .expect(400);
  });

  it('PATCH /days/:dayId with an empty body returns 400', async () => {
    await http()
      .patch(`${daysUrl()}/${dayId(0)}`)
      .set('Cookie', cookie())
      .send({})
      .expect(400);
  });

  it('DELETE /days/:dayId removes the day and renumbers (200)', async () => {
    const res = await http()
      .delete(`${daysUrl()}/${dayId(0)}`)
      .set('Cookie', cookie())
      .expect(200);

    const body = res.body as DetailResponse;
    expect(body.days.map((d) => [d.dayNumber, d.date, d.cityId])).toEqual([
      [1, '2026-12-01', 'cairo'],
      [2, '2026-12-02', 'paris'],
    ]);
  });

  it('a concurrent edit (real VersionError from save) becomes 409', async () => {
    save.mockRejectedValue(
      new MongooseError.VersionError(itinerary, 0, ['days']),
    );

    await http()
      .post(daysUrl())
      .set('Cookie', cookie())
      .send({ cityId: 'cairo' })
      .expect(409);
  });

  it("another user's itinerary returns 404", async () => {
    itineraryModel.findOne.mockReturnValue(mockQuery(null));

    await http()
      .post(daysUrl())
      .set('Cookie', cookie())
      .send({ cityId: 'cairo' })
      .expect(404);
  });
});
