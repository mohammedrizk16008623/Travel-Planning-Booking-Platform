import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
import { BudgetSummaryController } from './budget-summary.controller';
import { BudgetSummaryService } from './budget-summary.service';
import { ExchangeRate } from './exchange-rates/exchange-rate.schema';
import { ExchangeRatesService } from './exchange-rates/exchange-rates.service';
import { FETCH_FN, FxRatesClient } from './exchange-rates/fxrates-client';
import { ItinerariesService } from './itineraries.service';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { ReferenceDataService } from './reference-data.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/*
 * The test compiler builds each file on its own, so it cannot see that the
 * hotel bookings module's `status` enum is a string and fails to load that
 * schema (the real build is fine). These tests replace the reservations
 * service anyway, so its module is swapped for an empty stand-in.
 */
jest.mock('../hotel-bookings/hotel-reservations.service', () => ({
  HotelReservationsService: class HotelReservationsService {},
}));

/**
 * GET /budget-summary through EVERY real layer: guards, validation,
 * controller, summary service, exchange-rate service and the FXRatesAPI
 * client. Only the network call (fetch) and database calls are faked.
 */
const TestItinerary = model<Itinerary>('SummaryHttpItinerary', ItinerarySchema);

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('GET /api/itineraries/:id/budget-summary (HTTP, full chain)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const userId = new Types.ObjectId().toString();
  const dayId = new Types.ObjectId();
  const itinerary = TestItinerary.hydrate({
    _id: new Types.ObjectId(),
    __v: 0,
    ownerId: new Types.ObjectId(userId),
    title: 'Trip',
    countries: ['EG'],
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    visibility: 'private',
    isHidden: false,
    days: [{ _id: dayId, cityId: 'cairo', notes: '' }],
    clonedFrom: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const fetchFn = jest.fn();
  const exchangeRateModel = { findOne: jest.fn(), updateOne: jest.fn() };
  const userModel = {
    findById: jest.fn((id: string) =>
      mockQuery({
        _id: id,
        name: 'Y',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        preferredCurrency: 'EGP',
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
      controllers: [BudgetSummaryController],
      providers: [
        BudgetSummaryService,
        {
          provide: ItineraryBookingsService,
          useValue: { bookingsForBudget: jest.fn(() => Promise.resolve([])) },
        },
        ExchangeRatesService,
        FxRatesClient,
        ItinerariesService,
        ReferenceDataService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: FETCH_FN, useValue: fetchFn },
        {
          provide: ConfigService,
          useValue: { get: (k: string) => ({ FXRATES_API_KEY: 'k' })[k] },
        },
        { provide: ItineraryCascadeService, useValue: {} },
        { provide: getConnectionToken(), useValue: fakeConnection() },
        { provide: `${User.name}Model`, useValue: userModel },
        {
          provide: `${Itinerary.name}Model`,
          useValue: { findOne: jest.fn(() => mockQuery(itinerary)) },
        },
        {
          provide: `${BudgetEntry.name}Model`,
          useValue: {
            find: jest.fn(() =>
              mockQuery([
                { dayId, category: 'food', amount: 10, currency: 'USD' },
              ]),
            ),
          },
        },
        {
          provide: `${Activity.name}Model`,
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
        { provide: `${ExchangeRate.name}Model`, useValue: exchangeRateModel },
        {
          provide: `${ITINERARY_COUNTRY_MODEL}Model`,
          useValue: {
            distinct: jest.fn(() => mockQuery(['EGP', 'EUR', 'USD'])),
          },
        },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: {} },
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
    exchangeRateModel.findOne.mockReturnValue(mockQuery(null));
    exchangeRateModel.updateOne.mockReturnValue(mockQuery({}));
    fetchFn.mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          base: 'USD',
          date: '2026-11-04',
          rates: { EGP: 50, EUR: 0.9 },
        }),
        { status: 200 },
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
  const url = () =>
    `/api/itineraries/${itinerary._id.toString()}/budget-summary`;
  const http = () => request(app.getHttpServer());

  it("converts into the user's preferred currency with the rate date", async () => {
    const res = await http().get(url()).set('Cookie', cookie()).expect(200);

    expect(res.body).toMatchObject({
      currency: 'EGP',
      total: 500, // 10 USD at 50
      exchangeRates: { rateDate: '2026-11-04', stale: false },
    });
    // The real client called the (faked) API once, with the key from config.
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(String((fetchFn.mock.calls[0] as unknown[])[0]));
    expect(calledUrl.searchParams.get('api_key')).toBe('k');
  });

  it('accepts ?currency= in lower case', async () => {
    const res = await http()
      .get(`${url()}?currency=eur`)
      .set('Cookie', cookie())
      .expect(200);
    expect(res.body).toMatchObject({ currency: 'EUR', total: 9 });
  });

  it.each([
    ['an unsupported currency', 'GBP'],
    ['an empty currency', ''],
    ['a malformed currency', 'EUROS'],
  ])('rejects %s with 400', async (_label, currency) => {
    await http()
      .get(`${url()}?currency=${currency}`)
      .set('Cookie', cookie())
      .expect(400);
  });

  it('API down and nothing cached: 503 with a clear message', async () => {
    fetchFn.mockRejectedValue(new TypeError('fetch failed'));
    const res = await http().get(url()).set('Cookie', cookie()).expect(503);
    expect((res.body as { message: string }).message).toMatch(
      /Exchange rates are currently unavailable/,
    );
  });

  it('API returns garbage: falls back to the stale cache', async () => {
    fetchFn.mockResolvedValue(new Response('<html>oops</html>'));
    exchangeRateModel.findOne.mockReturnValue(
      mockQuery({
        base: 'USD',
        rates: { USD: 1, EGP: 40 },
        rateDate: '2026-10-30',
        fetchedAt: new Date('2026-10-30T09:00:00.000Z'),
      }),
    );

    const res = await http().get(url()).set('Cookie', cookie()).expect(200);
    expect(res.body).toMatchObject({
      total: 400,
      exchangeRates: { rateDate: '2026-10-30', stale: true },
    });
  });

  it('requires login (401)', async () => {
    await http().get(url()).expect(401);
  });
});
