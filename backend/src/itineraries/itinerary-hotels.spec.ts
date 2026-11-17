import {
  BadRequestException,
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

import { HotelsService } from '../hotels/hotels.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ItinerariesService } from './itineraries.service';
import { ItineraryHotelsController } from './itinerary-hotels.controller';
import { ItineraryHotelsService } from './itinerary-hotels.service';
import {
  Itinerary,
  ItineraryDocument,
  ItinerarySchema,
} from './schemas/itinerary.schema';
import { mockQuery } from './testing/mock-query';

const TestItinerary = model<Itinerary>('HotelsSpecItinerary', ItinerarySchema);

/**
 * ITN-25 over HTTP: guards, validation, controller and the real
 * ItineraryHotelsService. The itinerary lookup and Ziad's HotelsService are
 * faked; this checks WHAT is searched for, not how hotels are found.
 */
describe('GET /api/itineraries/:id/hotels (ITN-25)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let itinerary: ItineraryDocument;
  const userId = new Types.ObjectId().toString();
  // Days: Cairo, Cairo, Paris, Cairo (two separate Cairo groups).
  const days = Array.from({ length: 4 }, () => new Types.ObjectId());

  const itinerariesService = { getOwnedOrThrow: jest.fn() };
  const hotelsService = { searchHotels: jest.fn() };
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

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ItineraryHotelsController],
      providers: [
        ItineraryHotelsService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ItinerariesService, useValue: itinerariesService },
        { provide: HotelsService, useValue: hotelsService },
        { provide: `${User.name}Model`, useValue: userModel },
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
      startDate: new Date('2027-03-01T00:00:00.000Z'),
      visibility: 'private',
      isHidden: false,
      days: ['cairo', 'cairo', 'paris', 'cairo'].map((cityId, i) => ({
        _id: days[i],
        cityId,
        notes: '',
      })),
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    itinerariesService.getOwnedOrThrow.mockResolvedValue(itinerary);
    hotelsService.searchHotels.mockResolvedValue({
      items: ['hotel'],
      total: 1,
    });
  });

  const cookie = () =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'y@x.com',
      role: 'user',
      type: 'access',
      sid: 'sid',
    })}`;
  const url = (query: string) =>
    `/api/itineraries/${itinerary._id.toString()}/hotels?${query}`;
  const http = () => request(app.getHttpServer());
  const searchedWith = () =>
    (hotelsService.searchHotels.mock.calls[0] as [Record<string, unknown>])[0];

  it("searches the group's city and dates (any day of the group works)", async () => {
    // Day 2 is the second day of the first Cairo group (days 1-2).
    const res = await http()
      .get(url(`dayId=${days[1].toString()}&guests=3&rooms=2`))
      .set('Cookie', cookie())
      .expect(200);

    expect(searchedWith()).toMatchObject({
      cityId: 'cairo',
      checkIn: '2027-03-01', // first day of the group
      checkOut: '2027-03-03', // the day AFTER its last day (day 2)
      guests: 3,
      rooms: 2,
      page: 1,
    });
    expect(res.body).toMatchObject({
      cityGroup: { cityId: 'cairo', firstDayNumber: 1, lastDayNumber: 2 },
      hotels: { items: ['hotel'], total: 1 },
    });
  });

  it('a later visit to the same city is its own group with its own dates', async () => {
    await http()
      .get(url(`dayId=${days[3].toString()}&guests=1`))
      .set('Cookie', cookie())
      .expect(200);

    expect(searchedWith()).toMatchObject({
      cityId: 'cairo',
      checkIn: '2027-03-04',
      checkOut: '2027-03-05',
      rooms: 1, // default
    });
  });

  it("returns 404 for a day that isn't in this itinerary", async () => {
    await http()
      .get(url(`dayId=${new Types.ObjectId().toString()}&guests=1`))
      .set('Cookie', cookie())
      .expect(404);
    expect(hotelsService.searchHotels).not.toHaveBeenCalled();
  });

  it("returns 404 for someone else's itinerary", async () => {
    itinerariesService.getOwnedOrThrow.mockRejectedValue(
      new NotFoundException('Itinerary not found'),
    );
    await http()
      .get(url(`dayId=${days[0].toString()}&guests=1`))
      .set('Cookie', cookie())
      .expect(404);
  });

  it("passes on hotel search's own errors (e.g. check-in in the past)", async () => {
    hotelsService.searchHotels.mockRejectedValue(
      new BadRequestException('Check-in date cannot be in the past.'),
    );
    const res = await http()
      .get(url(`dayId=${days[0].toString()}&guests=1`))
      .set('Cookie', cookie())
      .expect(400);
    expect((res.body as { message: string }).message).toBe(
      'Check-in date cannot be in the past.',
    );
  });

  it.each([
    ['no dayId', 'guests=1'],
    ['malformed dayId', 'dayId=abc&guests=1'],
    ['no guests', `dayId=${days[0].toString()}`],
    ['0 guests', `dayId=${days[0].toString()}&guests=0`],
    ['guests not a number', `dayId=${days[0].toString()}&guests=two`],
    ['0 rooms', `dayId=${days[0].toString()}&guests=1&rooms=0`],
    [
      'unknown parameter',
      `dayId=${days[0].toString()}&guests=1&checkIn=2027-01-01`,
    ],
  ])('rejects %s with 400', async (_label, query) => {
    await http().get(url(query)).set('Cookie', cookie()).expect(400);
    expect(hotelsService.searchHotels).not.toHaveBeenCalled();
  });

  it('requires login (401)', async () => {
    await http()
      .get(url(`dayId=${days[0].toString()}&guests=1`))
      .expect(401);
  });
});
