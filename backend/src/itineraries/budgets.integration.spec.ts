import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { BudgetEntriesController } from './budget-entries.controller';
import { BudgetEntriesService } from './budget-entries.service';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { ReferenceDataService } from './reference-data.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry, BudgetEntrySchema } from './schemas/budget-entry.schema';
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
import {
  TransportCost,
  TransportCostSchema,
} from './schemas/transport-cost.schema';
import { TransportCostsController } from './transport-costs.controller';
import { TransportCostsService } from './transport-costs.service';
import { fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/**
 * Budget entries and transport costs over HTTP: guards, ValidationPipe, the
 * controllers and the REAL services. Only database calls are faked.
 */
const TestItinerary = model<Itinerary>('BudgetsHttpItinerary', ItinerarySchema);
const TestBudget = model<BudgetEntry>('BudgetsHttpEntry', BudgetEntrySchema);
const TestTransport = model<TransportCost>(
  'BudgetsHttpTransport',
  TransportCostSchema,
);

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('Budgets and transport costs (HTTP, real services)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let itinerary: ItineraryDocument;
  const userId = new Types.ObjectId().toString();

  const itineraryModel = { findOne: jest.fn(), updateOne: jest.fn() };
  const budgetModel = { create: jest.fn(), findOne: jest.fn() };
  const transportModel = { create: jest.fn(), findOne: jest.fn() };
  const countryModel = {
    distinct: jest.fn(() => mockQuery(['EGP', 'EUR', 'USD'])),
  };
  const cityModel = {
    find: jest.fn((filter: { city_id: { $in: string[] } }) =>
      mockQuery(
        filter.city_id.$in
          .filter((cityId) => ['cairo', 'paris'].includes(cityId))
          .map((city_id) => ({ city_id })),
      ),
    ),
  };
  const userModel = {
    findById: jest.fn(() =>
      mockQuery({
        _id: new Types.ObjectId(userId),
        name: 'Y',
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
      controllers: [BudgetEntriesController, TransportCostsController],
      providers: [
        BudgetEntriesService,
        TransportCostsService,
        ItinerariesService,
        ReferenceDataService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ItineraryCascadeService, useValue: {} },
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${BudgetEntry.name}Model`, useValue: budgetModel },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        { provide: `${TransportCost.name}Model`, useValue: transportModel },
        { provide: `${Activity.name}Model`, useValue: {} },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: cityModel },
        { provide: getConnectionToken(), useValue: fakeConnection() },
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
      days: [
        { _id: new Types.ObjectId(), cityId: 'cairo', notes: '' },
        { _id: new Types.ObjectId(), cityId: 'paris', notes: '' },
      ],
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    itineraryModel.findOne.mockReturnValue(mockQuery(itinerary));
    itineraryModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));
    budgetModel.create.mockImplementation((docs: Record<string, unknown>[]) =>
      Promise.resolve(
        docs.map((d) =>
          TestBudget.hydrate({ _id: new Types.ObjectId(), ...d }),
        ),
      ),
    );
    transportModel.create.mockImplementation(
      (docs: Record<string, unknown>[]) =>
        Promise.resolve(
          docs.map((d) =>
            TestTransport.hydrate({ _id: new Types.ObjectId(), ...d }),
          ),
        ),
    );
  });

  const cookie = () =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'y@x.com',
      role: 'user',
      type: 'access',
      sid: 'test-session-id',
    })}`;
  const http = () => request(app.getHttpServer());
  const dayId = (i: number) => itinerary.days[i]._id.toString();
  const budgetUrl = () =>
    `/api/itineraries/${itinerary._id.toString()}/days/${dayId(0)}/budgets`;
  const transportUrl = () =>
    `/api/itineraries/${itinerary._id.toString()}/transport-costs`;

  describe('POST .../days/:dayId/budgets (ITN-14)', () => {
    const valid = { category: 'food', amount: 99.99, currency: 'egp' };

    it('creates an entry (201) with an upper-cased currency', async () => {
      const res = await http()
        .post(budgetUrl())
        .set('Cookie', cookie())
        .send({ ...valid, note: '  dinner ' })
        .expect(201);
      expect(res.body).toMatchObject({
        category: 'food',
        amount: 99.99,
        currency: 'EGP',
        note: 'dinner',
      });
    });

    it('accepts an amount of 0', async () => {
      await http()
        .post(budgetUrl())
        .set('Cookie', cookie())
        .send({ ...valid, amount: 0 })
        .expect(201);
    });

    it.each([
      ['missing category', { category: undefined }],
      ['unknown category', { category: 'shopping' }],
      [
        'intercity transport as a daily category',
        { category: 'intercity_transport' },
      ],
      ['negative amount', { amount: -0.01 }],
      ['3 decimals', { amount: 1.005 }],
      ['amount as a string', { amount: '10' }],
      ['huge amount', { amount: 1e12 }],
      ['null amount', { amount: null }],
      ['2-letter currency', { currency: 'EG' }],
      ['null currency', { currency: null }],
      ['null note', { note: null }],
      ['note over 200 chars', { note: 'n'.repeat(201) }],
      ['dayId in the body', { dayId: new Types.ObjectId().toString() }],
    ])('rejects %s with 400', async (_label, override) => {
      await http()
        .post(budgetUrl())
        .set('Cookie', cookie())
        .send({ ...valid, ...override })
        .expect(400);
      expect(budgetModel.create).not.toHaveBeenCalled();
    });

    it('rejects an unsupported currency (valid format) with 400', async () => {
      await http()
        .post(budgetUrl())
        .set('Cookie', cookie())
        .send({ ...valid, currency: 'GBP' })
        .expect(400);
    });

    it("returns 404 for a day that isn't in the itinerary", async () => {
      await http()
        .post(
          `/api/itineraries/${itinerary._id.toString()}/days/${new Types.ObjectId().toString()}/budgets`,
        )
        .set('Cookie', cookie())
        .send(valid)
        .expect(404);
    });
  });

  describe('PATCH /api/budgets/:id (ITN-14)', () => {
    it.each([
      ['empty body', {}],
      ['null amount', { amount: null }],
      ['null category', { category: null }],
    ])('rejects %s with 400', async (_label, body) => {
      budgetModel.findOne.mockReturnValue(mockQuery(null));
      await http()
        .patch(`/api/budgets/${new Types.ObjectId().toString()}`)
        .set('Cookie', cookie())
        .send(body)
        .expect(400);
    });
  });

  describe('POST .../transport-costs (ITN-16)', () => {
    const valid = () => ({
      mode: 'train',
      fromCityId: ' Cairo ',
      toCityId: 'paris',
      amount: 120,
      currency: 'EUR',
      dayId: dayId(1),
    });

    it('creates a transport cost (201) with normalised city ids', async () => {
      const res = await http()
        .post(transportUrl())
        .set('Cookie', cookie())
        .send(valid())
        .expect(201);
      expect(res.body).toMatchObject({
        mode: 'train',
        fromCityId: 'cairo',
        toCityId: 'paris',
        dayId: dayId(1),
      });
    });

    it.each([
      ['unknown mode', { mode: 'rocket' }],
      ['missing dayId', { dayId: undefined }],
      ['malformed dayId', { dayId: 'day-2' }],
      ['null fromCityId', { fromCityId: null }],
      ['blank toCityId', { toCityId: '  ' }],
      ['same city twice', { toCityId: 'cairo' }],
      ['unknown city', { toCityId: 'atlantis' }],
      ['negative amount', { amount: -5 }],
      ['unsupported currency', { currency: 'JPY' }],
    ])('rejects %s with 400', async (_label, override) => {
      await http()
        .post(transportUrl())
        .set('Cookie', cookie())
        .send({ ...valid(), ...override })
        .expect(400);
      expect(transportModel.create).not.toHaveBeenCalled();
    });

    it("returns 404 for a dayId that isn't in the itinerary", async () => {
      await http()
        .post(transportUrl())
        .set('Cookie', cookie())
        .send({ ...valid(), dayId: new Types.ObjectId().toString() })
        .expect(404);
    });

    it('returns 404 when the day is deleted at the same moment', async () => {
      itineraryModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 0 }));
      await http()
        .post(transportUrl())
        .set('Cookie', cookie())
        .send(valid())
        .expect(404);
      expect(transportModel.create).not.toHaveBeenCalled();
    });

    it('requires login (401)', async () => {
      await http().post(transportUrl()).send(valid()).expect(401);
    });
  });
});
