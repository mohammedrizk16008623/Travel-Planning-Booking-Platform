import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { User } from '../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ItinerariesController } from './itineraries.controller';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { PublicItinerariesController } from './public-itineraries.controller';
import { PublicItinerariesService } from './public-itineraries.service';
import { ReferenceDataService } from './reference-data.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { Itinerary } from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { ImageStorageService } from './storage/image-storage.service';
import { fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/**
 * Public routes over HTTP, registered TOGETHER with the login-protected
 * ItinerariesController (as in the real module), to prove that guests reach
 * "public/..." and everything else still requires login.
 */

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('Public itineraries (HTTP)', () => {
  let app: INestApplication<App>;
  const publicItinerary = {
    _id: new Types.ObjectId(),
    ownerId: new Types.ObjectId(),
    title: 'Paris week',
    countries: ['FR'],
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    visibility: 'public',
    isHidden: false,
    days: [{ _id: new Types.ObjectId(), cityId: 'paris', notes: '' }],
    clonedFrom: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const itineraryModel = {
    find: jest.fn(() => mockQuery([publicItinerary])),
    findOne: jest.fn(() =>
      mockQuery<typeof publicItinerary | null>(publicItinerary),
    ),
    countDocuments: jest.fn(() => mockQuery(1)),
  };
  const childModel = { find: jest.fn(() => mockQuery([])) };
  const userModel = {
    findById: jest.fn(() =>
      mockQuery({ name: 'Author Name', email: 'secret@example.com' }),
    ),
    distinct: jest.fn(() => mockQuery([])),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      // Same order as ItinerariesModule.
      controllers: [PublicItinerariesController, ItinerariesController],
      providers: [
        PublicItinerariesService,
        ItinerariesService,
        ReferenceDataService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ItineraryCascadeService, useValue: {} },
        { provide: ImageStorageService, useValue: {} },
        { provide: getConnectionToken(), useValue: fakeConnection() },
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${Activity.name}Model`, useValue: childModel },
        { provide: `${BudgetEntry.name}Model`, useValue: childModel },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        { provide: `${TransportCost.name}Model`, useValue: childModel },
        {
          provide: `${ITINERARY_COUNTRY_MODEL}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        {
          provide: `${ITINERARY_CITY_MODEL}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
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
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const http = () => request(app.getHttpServer());

  it('guests can search (200, no login)', async () => {
    const res = await http()
      .get(
        '/api/itineraries/public/search?q=paris&minDays=1&maxDays=7&country=fr',
      )
      .expect(200);
    expect(res.body).toMatchObject({
      items: [{ title: 'Paris week', dayCount: 1 }],
      total: 1,
    });
  });

  it('guests can view a public itinerary with its author name only', async () => {
    const res = await http()
      .get(`/api/itineraries/public/${publicItinerary._id.toString()}`)
      .expect(200);

    expect(res.body).toMatchObject({
      title: 'Paris week',
      author: { name: 'Author Name' },
    });
    expect(JSON.stringify(res.body)).not.toContain('secret@example.com');
  });

  it('a private/hidden/missing itinerary is 404 for guests', async () => {
    itineraryModel.findOne.mockReturnValueOnce(mockQuery(null));
    await http()
      .get(`/api/itineraries/public/${new Types.ObjectId().toString()}`)
      .expect(404);
  });

  it.each([
    ['empty keyword', 'q='],
    ['minDays not a number', 'minDays=abc'],
    ['minDays above 60', 'minDays=61'],
    ['negative maxDays', 'maxDays=-1'],
    ['minDays > maxDays', 'minDays=5&maxDays=2'],
    ['3-letter country', 'country=FRA'],
    ['page 0', 'page=0'],
    ['unknown parameter', 'sort=title'],
  ])('search rejects %s with 400', async (_label, query) => {
    await http().get(`/api/itineraries/public/search?${query}`).expect(400);
  });

  it('malformed public id is 400', async () => {
    await http().get('/api/itineraries/public/not-an-id').expect(400);
  });

  it('cloning requires login (401)', async () => {
    await http()
      .post(`/api/itineraries/${publicItinerary._id.toString()}/clone`)
      .expect(401);
  });

  it("the owner's private routes still require login (401)", async () => {
    await http().get('/api/itineraries').expect(401);
    await http()
      .get(`/api/itineraries/${publicItinerary._id.toString()}`)
      .expect(401);
  });
});
