import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Types } from 'mongoose';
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
import { Itinerary } from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/**
 * Integration of the real layers: guards -> ValidationPipe -> controller ->
 * REAL service. Only the database models are fake.
 *
 * This is the boundary the "explicit null" bug slipped through: the DTO and
 * the service disagreed about what "not sent" means, and tests that checked
 * each layer separately could not see it.
 */

interface ItineraryResponse {
  title: string;
  countries: string[];
  startDate: string;
  visibility: string;
  days: { dayNumber: number; date: string }[];
}

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('Itineraries (controller + validation + real service)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const userId = new Types.ObjectId().toString();

  const itineraryModel = {
    create: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
    deleteOne: jest.fn(),
  };
  const countryModel = { find: jest.fn() };
  const cityModel = { find: jest.fn() };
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

  function storedItinerary(overrides: Record<string, unknown> = {}) {
    return {
      _id: new Types.ObjectId(),
      ownerId: new Types.ObjectId(userId),
      title: 'Trip',
      countries: ['EG', 'FR'],
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      visibility: 'private',
      isHidden: false,
      days: [{ _id: new Types.ObjectId(), cityId: 'paris', notes: '' }],
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      save: jest.fn(() => Promise.resolve()),
      ...overrides,
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ItinerariesController],
      providers: [
        ItinerariesService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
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
  });

  const cookie = () =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'y@x.com',
      role: 'user',
      type: 'access',
      sid: 'test-session-id',
    })}`;
  const server = () => app.getHttpServer();

  it.each(['title', 'countries', 'startDate', 'visibility'])(
    'PATCH with %s: null is rejected before the database is touched',
    async (field) => {
      await request(server())
        .patch(`/api/itineraries/${new Types.ObjectId().toString()}`)
        .set('Cookie', cookie())
        .send({ [field]: null })
        .expect(400);

      expect(itineraryModel.findOne).not.toHaveBeenCalled();
    },
  );

  it('PATCH with a valid partial body saves only that change', async () => {
    const doc = storedItinerary();
    itineraryModel.findOne.mockReturnValue(mockQuery(doc));

    const res = await request(server())
      .patch(`/api/itineraries/${doc._id.toString()}`)
      .set('Cookie', cookie())
      .send({ title: '  Renamed  ', startDate: '2027-01-10' })
      .expect(200);

    const body = res.body as ItineraryResponse;
    expect(doc.save).toHaveBeenCalledTimes(1);
    expect(body.title).toBe('Renamed');
    expect(body.countries).toEqual(['EG', 'FR']);
    // Derived date follows the new start date.
    expect(body.days[0]).toMatchObject({ dayNumber: 1, date: '2027-01-10' });
  });

  it('PATCH that removes a country still used by a day returns 409', async () => {
    const doc = storedItinerary();
    itineraryModel.findOne.mockReturnValue(mockQuery(doc));
    countryModel.find.mockReturnValue(mockQuery([{ code: 'EG' }]));
    cityModel.find.mockReturnValue(
      mockQuery([{ city_id: 'paris', name: 'Paris', country_code: 'FR' }]),
    );

    await request(server())
      .patch(`/api/itineraries/${doc._id.toString()}`)
      .set('Cookie', cookie())
      .send({ countries: ['eg'] })
      .expect(409);

    expect(doc.save).not.toHaveBeenCalled();
  });

  it('POST with an unknown country returns 400 and creates nothing', async () => {
    countryModel.find.mockReturnValue(mockQuery([{ code: 'EG' }]));

    const res = await request(server())
      .post('/api/itineraries')
      .set('Cookie', cookie())
      .send({ title: 'Trip', countries: ['EG', 'zz'], startDate: '2026-12-01' })
      .expect(400);

    expect((res.body as { message: string }).message).toBe(
      'Unknown country code(s): ZZ',
    );
    expect(itineraryModel.create).not.toHaveBeenCalled();
  });

  it('POST with a valid body creates a private itinerary', async () => {
    countryModel.find.mockReturnValue(mockQuery([{ code: 'EG' }]));
    itineraryModel.create.mockImplementation((data: Record<string, unknown>) =>
      Promise.resolve(storedItinerary({ ...data, days: [] })),
    );

    const res = await request(server())
      .post('/api/itineraries')
      .set('Cookie', cookie())
      .send({ title: 'Trip', countries: ['eg'], startDate: '2026-12-01' })
      .expect(201);

    expect(res.body).toMatchObject({
      countries: ['EG'],
      startDate: '2026-12-01',
      visibility: 'private',
    });
  });

  it("GET someone else's itinerary returns 404", async () => {
    itineraryModel.findOne.mockReturnValue(mockQuery(null));

    await request(server())
      .get(`/api/itineraries/${new Types.ObjectId().toString()}`)
      .set('Cookie', cookie())
      .expect(404);
  });
});
