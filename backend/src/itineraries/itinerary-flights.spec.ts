import {
  INestApplication,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { FLIGHT_SEARCH_PORT } from './flight-search.port';
import { ItinerariesService } from './itineraries.service';
import { ItineraryFlightsController } from './itinerary-flights.controller';
import { ItineraryFlightsService } from './itinerary-flights.service';
import { ReferenceDataService } from './reference-data.service';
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
import { mockQuery } from './testing/mock-query';

const TestItinerary = model<Itinerary>('FlightsSpecItinerary', ItinerarySchema);

/** The seeded airports these tests use. */
const AIRPORTS = [
  { iata_code: 'CAI', name: 'Cairo International Airport', city_id: 'cairo' },
  { iata_code: 'CDG', name: 'Charles de Gaulle Airport', city_id: 'paris' },
  { iata_code: 'LHR', name: 'Heathrow Airport', city_id: 'london' },
];

/**
 * ITN-26 over HTTP: guards, validation, controller, the real
 * ItineraryFlightsService and the real ReferenceDataService (airport model
 * faked). The flight search is only ever a fake FLIGHT_SEARCH_PORT, or absent.
 */
describe('GET /api/itineraries/:id/flights (ITN-26)', () => {
  const userId = new Types.ObjectId().toString();
  let itinerary: ItineraryDocument;

  const itinerariesService = { getOwnedOrThrow: jest.fn() };
  const flightSearch = { search: jest.fn() };
  const airportModel = {
    find: jest.fn((filter: { city_id: string }) =>
      mockQuery(AIRPORTS.filter((a) => a.city_id === filter.city_id)),
    ),
    findOne: jest.fn((filter: { iata_code: string }) =>
      mockQuery(AIRPORTS.find((a) => a.iata_code === filter.iata_code) ?? null),
    ),
  };
  const userModel = {
    findById: jest.fn(() =>
      mockQuery({
        _id: new Types.ObjectId(userId),
        name: 'Y',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        activeSessionId: 'sid',
      }),
    ),
    updateOne: jest.fn(() => Promise.resolve({ matchedCount: 1 })),
  };

  async function buildApp(withFlightSearch: boolean) {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ItineraryFlightsController],
      providers: [
        ItineraryFlightsService,
        ReferenceDataService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ItinerariesService, useValue: itinerariesService },
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: airportModel },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: {} },
        ...(withFlightSearch
          ? [{ provide: FLIGHT_SEARCH_PORT, useValue: flightSearch }]
          : []),
      ],
    }).compile();

    const app = moduleRef.createNestApplication<INestApplication<App>>();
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
    return { app, jwt: moduleRef.get(JwtService) };
  }

  function makeItinerary(cityIds: string[]): ItineraryDocument {
    return TestItinerary.hydrate({
      _id: new Types.ObjectId(),
      __v: 0,
      ownerId: new Types.ObjectId(userId),
      title: 'Trip',
      countries: ['EG', 'FR'],
      startDate: new Date('2027-03-01T00:00:00.000Z'),
      visibility: 'private',
      isHidden: false,
      days: cityIds.map((cityId) => ({
        _id: new Types.ObjectId(),
        cityId,
        notes: '',
      })),
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    // Day 1 Cairo (1 Mar), day 2 Cairo, day 3 Paris (3 Mar).
    itinerary = makeItinerary(['cairo', 'cairo', 'paris']);
    itinerariesService.getOwnedOrThrow.mockImplementation(() =>
      Promise.resolve(itinerary),
    );
    flightSearch.search.mockResolvedValue({ items: ['flight'], total: 1 });
  });

  const cookieFor = (jwt: JwtService) =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'y@x.com',
      role: 'user',
      type: 'access',
      sid: 'sid',
    })}`;
  const url = (query: string) =>
    `/api/itineraries/${itinerary._id.toString()}/flights?${query}`;

  describe('with the flight search available', () => {
    let app: INestApplication<App>;
    let cookie: string;

    beforeAll(async () => {
      const built = await buildApp(true);
      app = built.app;
      cookie = cookieFor(built.jwt);
    });

    afterAll(async () => {
      await app.close();
    });

    const get = (query: string) =>
      request(app.getHttpServer()).get(url(query)).set('Cookie', cookie);

    it('defaults: round trip from the origin to day 1 city, start date to last day', async () => {
      const res = await get('origin=LHR').expect(200);

      expect(flightSearch.search).toHaveBeenCalledTimes(1);
      expect(flightSearch.search).toHaveBeenCalledWith({
        originAirport: 'LHR',
        destinationAirports: ['CAI'],
        departureDate: '2027-03-01', // the start date
        returnDate: '2027-03-03', // the last day's date
        passengers: { adults: 1, children: 0, infants: 0 },
        cabin: null,
        page: 1,
        returnPage: 1,
      });
      expect(res.body).toEqual({
        searchContext: {
          cityId: 'cairo',
          tripType: 'round-trip',
          originAirport: { iata: 'LHR', name: 'Heathrow Airport' },
          destinationAirports: [
            { iata: 'CAI', name: 'Cairo International Airport' },
          ],
          departureDate: '2027-03-01',
          returnDate: '2027-03-03',
          passengers: { adults: 1, children: 0, infants: 0 },
          cabin: null,
        },
        // The port's result, passed through unchanged.
        flights: { items: ['flight'], total: 1 },
      });
    });

    it('accepts a lowercase origin and normalises it', async () => {
      await get('origin=lhr').expect(200);
      expect(flightSearch.search).toHaveBeenCalledWith(
        expect.objectContaining({ originAirport: 'LHR' }),
      );
    });

    it('uses overrides when given, passing passengers and cabin through', async () => {
      await get(
        'origin=CDG&departureDate=2027-02-28&returnDate=2027-03-10' +
          '&adults=2&children=1&infants=1&cabin=Business&page=2&returnPage=3',
      ).expect(200);

      expect(flightSearch.search).toHaveBeenCalledWith({
        originAirport: 'CDG',
        destinationAirports: ['CAI'],
        departureDate: '2027-02-28',
        returnDate: '2027-03-10',
        passengers: { adults: 2, children: 1, infants: 1 },
        cabin: 'Business',
        page: 2,
        returnPage: 3,
      });
    });

    it('one-way sends returnDate null and ignores a supplied returnDate', async () => {
      const res = await get(
        'origin=LHR&tripType=one-way&returnDate=2027-03-10',
      ).expect(200);

      expect(flightSearch.search).toHaveBeenCalledWith(
        expect.objectContaining({ returnDate: null }),
      );
      expect(res.body).toMatchObject({
        searchContext: { tripType: 'one-way', returnDate: null },
      });
    });

    it('does NOT reject past dates (the flight search owns that rule)', async () => {
      await get('origin=LHR&departureDate=2020-01-01').expect(200);
      expect(flightSearch.search).toHaveBeenCalledWith(
        expect.objectContaining({ departureDate: '2020-01-01' }),
      );
    });

    it('returnDate before departureDate is 400', async () => {
      await get(
        'origin=LHR&departureDate=2027-03-05&returnDate=2027-03-04',
      ).expect(400);
      expect(flightSearch.search).not.toHaveBeenCalled();
    });

    it('an unknown origin airport is 400', async () => {
      const res = await get('origin=XYZ').expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Unknown airport: XYZ',
      );
    });

    it('an origin inside the destination city is 400', async () => {
      const res = await get('origin=CAI').expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Origin is already in the destination city',
      );
    });

    it('an itinerary with no days is 409', async () => {
      itinerary = makeItinerary([]);
      await get('origin=LHR').expect(409);
    });

    it('a day-1 city with no airport is 404', async () => {
      itinerary = makeItinerary(['alexandria']);
      const res = await get('origin=LHR').expect(404);
      expect((res.body as { message: string }).message).toBe(
        'No airport is listed for alexandria',
      );
    });

    it("another user's or a missing itinerary is 404", async () => {
      itinerariesService.getOwnedOrThrow.mockRejectedValue(
        new NotFoundException('Itinerary not found'),
      );
      await get('origin=LHR').expect(404);
      expect(flightSearch.search).not.toHaveBeenCalled();
    });

    it.each([
      ['no origin', ''],
      ['2-letter origin', 'origin=LH'],
      ['origin with a digit', 'origin=L4R'],
      ['unknown trip type', 'origin=LHR&tripType=multi-city'],
      ['impossible date', 'origin=LHR&departureDate=2027-02-30'],
      ['badly formatted date', 'origin=LHR&returnDate=03/05/2027'],
      ['0 adults', 'origin=LHR&adults=0'],
      ['negative children', 'origin=LHR&children=-1'],
      ['fractional infants', 'origin=LHR&infants=0.5'],
      ['unknown cabin', 'origin=LHR&cabin=Luxury'],
      ['page 0', 'origin=LHR&page=0'],
      ['unknown parameter', 'origin=LHR&destination=CDG'],
    ])('rejects %s with 400', async (_label, query) => {
      await get(query).expect(400);
      expect(flightSearch.search).not.toHaveBeenCalled();
    });

    it('requires login (401)', async () => {
      await request(app.getHttpServer()).get(url('origin=LHR')).expect(401);
    });
  });

  describe('before the flight search exists (no FLIGHT_SEARCH_PORT)', () => {
    let app: INestApplication<App>;
    let cookie: string;

    beforeAll(async () => {
      const built = await buildApp(false);
      app = built.app;
      cookie = cookieFor(built.jwt);
    });

    afterAll(async () => {
      await app.close();
    });

    const get = (query: string) =>
      request(app.getHttpServer()).get(url(query)).set('Cookie', cookie);

    it('a valid request is 503 with a clear message', async () => {
      const res = await get('origin=LHR').expect(503);
      expect((res.body as { message: string }).message).toBe(
        'Flight search is not available yet (FLT-11)',
      );
    });

    it('validation and ownership errors still come first', async () => {
      await get('origin=LH').expect(400); // DTO
      await get('origin=XYZ').expect(400); // unknown airport
      await get('origin=CAI').expect(400); // origin in destination city
      itinerary = makeItinerary([]);
      await get('origin=LHR').expect(409); // no days
      itinerariesService.getOwnedOrThrow.mockRejectedValue(
        new NotFoundException('Itinerary not found'),
      );
      await get('origin=LHR').expect(404); // not mine
    });
  });
});
