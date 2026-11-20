import {
  INestApplication,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { HotelReservationsService } from '../hotel-bookings/hotel-reservations.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { FLIGHT_BOOKINGS_PORT } from './flight-bookings.port';
import { ItinerariesService } from './itineraries.service';
import { ItineraryBookingsController } from './itinerary-bookings.controller';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import {
  Itinerary,
  ItineraryDocument,
  ItinerarySchema,
} from './schemas/itinerary.schema';
import {
  ItineraryBooking,
  ItineraryBookingSchema,
} from './schemas/itinerary-booking.schema';
import { FAKE_SESSION, fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';

/*
 * The test compiler builds each file on its own, so it cannot see that the
 * hotel bookings module's `status` enum is a string and fails to load that
 * schema (the real build is fine). The reservations service is faked here
 * anyway, so its module is swapped for an empty stand-in (the class is still
 * the DI token).
 */
jest.mock('../hotel-bookings/hotel-reservations.service', () => ({
  HotelReservationsService: class HotelReservationsService {},
}));

const TestItinerary = model<Itinerary>(
  'BookingsSpecItinerary',
  ItinerarySchema,
);
const TestLink = model<ItineraryBooking>(
  'BookingsSpecLink',
  ItineraryBookingSchema,
);

/**
 * ITN-27 over HTTP: guards, validation, controller and the REAL
 * ItineraryBookingsService. The itinerary, Alaa's HotelReservationsService
 * and the flight bookings port are fakes; nothing about bookings is
 * re-implemented.
 */
describe('POST /api/itineraries/:id/bookings (ITN-27)', () => {
  const userId = new Types.ObjectId().toString();
  let itinerary: ItineraryDocument;

  const itinerariesService = {
    getOwnedOrThrow: jest.fn(),
    lockDayForWrite: jest.fn(),
  };
  const hotelReservations = { getMine: jest.fn() };
  const flightBookings = { findMine: jest.fn() };
  const bookingLinkModel = { create: jest.fn(), find: jest.fn() };
  const connection = fakeConnection();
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

  async function buildApp(withFlightBookings: boolean) {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ItineraryBookingsController],
      providers: [
        ItineraryBookingsService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ItinerariesService, useValue: itinerariesService },
        { provide: HotelReservationsService, useValue: hotelReservations },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModel,
        },
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: getConnectionToken(), useValue: connection },
        ...(withFlightBookings
          ? [{ provide: FLIGHT_BOOKINGS_PORT, useValue: flightBookings }]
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
    return {
      app,
      service: moduleRef.get(ItineraryBookingsService),
      cookie: `access_token=${moduleRef.get(JwtService).sign({
        sub: userId,
        email: 'y@x.com',
        role: 'user',
        type: 'access',
        sid: 'sid',
      })}`,
    };
  }

  const reservation = (status: string) => ({
    id: new Types.ObjectId().toString(),
    bookingReference: 'HTL-ABC123',
    status,
    hotel: { name: 'Nile Hotel' },
    checkInDate: new Date('2027-03-01T00:00:00.000Z'),
    checkOutDate: new Date('2027-03-04T00:00:00.000Z'),
    totalPrice: 4500.5,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    itinerary = TestItinerary.hydrate({
      _id: new Types.ObjectId(),
      __v: 0,
      ownerId: new Types.ObjectId(userId),
      title: 'Trip',
      countries: ['EG'],
      startDate: new Date('2027-03-01T00:00:00.000Z'),
      visibility: 'private',
      isHidden: false,
      days: [{ _id: new Types.ObjectId(), cityId: 'cairo', notes: '' }],
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    itinerariesService.getOwnedOrThrow.mockImplementation(() =>
      Promise.resolve(itinerary),
    );
    itinerariesService.lockDayForWrite.mockResolvedValue(undefined);
    hotelReservations.getMine.mockResolvedValue(reservation('Confirmed'));
    bookingLinkModel.create.mockImplementation(
      (docs: Record<string, unknown>[]) =>
        Promise.resolve(
          docs.map((d) =>
            TestLink.hydrate({ _id: new Types.ObjectId(), ...d }),
          ),
        ),
    );
  });

  const body = (overrides: Record<string, unknown> = {}) => ({
    type: 'hotel',
    bookingId: new Types.ObjectId().toString(),
    dayId: itinerary.days[0]._id.toString(),
    ...overrides,
  });
  const url = () => `/api/itineraries/${itinerary._id.toString()}/bookings`;

  describe('with flight bookings available', () => {
    let app: INestApplication<App>;
    let service: ItineraryBookingsService;
    let cookie: string;

    beforeAll(async () => {
      ({ app, service, cookie } = await buildApp(true));
    });

    afterAll(async () => {
      await app.close();
    });

    const post = (payload: Record<string, unknown>) =>
      request(app.getHttpServer())
        .post(url())
        .set('Cookie', cookie)
        .send(payload);

    it('links a confirmed hotel reservation (201), price in EGP, not converted', async () => {
      const payload = body();
      const res = await post(payload).expect(201);

      expect(hotelReservations.getMine).toHaveBeenCalledWith(
        userId,
        payload.bookingId,
      );
      expect(res.body).toMatchObject({
        type: 'hotel',
        bookingId: payload.bookingId,
        dayId: payload.dayId,
        bookingReference: 'HTL-ABC123',
        label: 'Nile Hotel, 1 Mar - 4 Mar 2027',
        amount: 4500.5,
        currency: 'EGP',
      });
      // Saved inside the transaction that re-checks the day.
      expect(itinerariesService.lockDayForWrite).toHaveBeenCalledWith(
        itinerary,
        payload.dayId,
        FAKE_SESSION,
      );
      const [, options] = bookingLinkModel.create.mock.calls[0] as [
        unknown,
        { session: unknown },
      ];
      expect(options.session).toBe(FAKE_SESSION);
    });

    it('a Completed booking can be linked too', async () => {
      hotelReservations.getMine.mockResolvedValue(reservation('Completed'));
      await post(body()).expect(201);
    });

    it.each(['Pending Payment', 'Expired', 'Cancelled'])(
      'a %s booking cannot be linked (409)',
      async (status) => {
        hotelReservations.getMine.mockResolvedValue(reservation(status));
        const res = await post(body()).expect(409);
        expect((res.body as { message: string }).message).toBe(
          `Only confirmed bookings can be linked (this one is ${status})`,
        );
        expect(bookingLinkModel.create).not.toHaveBeenCalled();
      },
    );

    it("someone else's booking is 404", async () => {
      hotelReservations.getMine.mockRejectedValue(
        new NotFoundException('Reservation not found.'),
      );
      await post(body()).expect(404);
      expect(bookingLinkModel.create).not.toHaveBeenCalled();
    });

    it("a day that isn't in the itinerary is 404 (checked before the booking)", async () => {
      await post(body({ dayId: new Types.ObjectId().toString() })).expect(404);
      expect(hotelReservations.getMine).not.toHaveBeenCalled();
    });

    it("someone else's itinerary is 404", async () => {
      itinerariesService.getOwnedOrThrow.mockRejectedValue(
        new NotFoundException('Itinerary not found'),
      );
      await post(body()).expect(404);
    });

    it('the same booking linked twice is 409', async () => {
      bookingLinkModel.create.mockRejectedValue(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );
      const res = await post(body()).expect(409);
      expect((res.body as { message: string }).message).toBe(
        'This booking is already linked to this itinerary',
      );
    });

    it('a day deleted at the same moment is 404 (no orphan link)', async () => {
      itinerariesService.lockDayForWrite.mockRejectedValue(
        new NotFoundException('Day not found in this itinerary'),
      );
      await post(body()).expect(404);
      expect(bookingLinkModel.create).not.toHaveBeenCalled();
    });

    it('links a confirmed flight booking through the port', async () => {
      flightBookings.findMine.mockResolvedValue({
        status: 'Confirmed',
        totalPrice: 12000,
        bookingReference: 'FLT-XYZ',
        label: 'CAI -> CDG, 1 Mar',
      });
      const res = await post(body({ type: 'flight' })).expect(201);
      expect(res.body).toMatchObject({
        type: 'flight',
        label: 'CAI -> CDG, 1 Mar',
        amount: 12000,
        currency: 'EGP',
      });
    });

    it("a flight booking that isn't mine is 404", async () => {
      flightBookings.findMine.mockResolvedValue(null);
      await post(body({ type: 'flight' })).expect(404);
    });

    it.each([
      ['unknown type', { type: 'train' }],
      ['malformed bookingId', { bookingId: 'abc' }],
      ['missing dayId', { dayId: undefined }],
      ['null type', { type: null }],
      ['unknown field', { amount: 1 }],
    ])('rejects %s with 400', async (_label, override) => {
      await post(body(override)).expect(400);
      expect(bookingLinkModel.create).not.toHaveBeenCalled();
    });

    it('requires login (401)', async () => {
      await request(app.getHttpServer()).post(url()).send(body()).expect(401);
    });

    it('budget: re-reads each booking, so one cancelled later stops counting', async () => {
      const links = [
        { type: 'hotel', status: 'Confirmed' },
        { type: 'hotel', status: 'Cancelled' },
        { type: 'hotel', status: 'gone' },
      ].map((l, i) => ({
        _id: new Types.ObjectId(),
        dayId: itinerary.days[0]._id,
        type: l.type,
        bookingId: new Types.ObjectId(),
        bookingReference: null,
        label: `L${i}`,
        amount: 100,
        currency: 'EGP',
        status: l.status,
      }));
      bookingLinkModel.find.mockReturnValue(mockQuery(links));
      hotelReservations.getMine.mockImplementation((_u: string, id: string) => {
        const link = links.find((l) => l.bookingId.toString() === id)!;
        return link.status === 'gone'
          ? Promise.reject(new NotFoundException('Reservation not found.'))
          : Promise.resolve(reservation(link.status));
      });

      const items = await service.bookingsForBudget(userId, itinerary._id);

      expect(items.map((i) => [i.label, i.status, i.counted])).toEqual([
        ['L0', 'Confirmed', true],
        ['L1', 'Cancelled', false],
        ['L2', 'Unavailable', false],
      ]);
    });
  });

  describe('before flight bookings exist (no FLIGHT_BOOKINGS_PORT)', () => {
    let app: INestApplication<App>;
    let cookie: string;

    beforeAll(async () => {
      ({ app, cookie } = await buildApp(false));
    });

    afterAll(async () => {
      await app.close();
    });

    const post = (payload: Record<string, unknown>) =>
      request(app.getHttpServer())
        .post(url())
        .set('Cookie', cookie)
        .send(payload);

    it('a flight link is 503 with a clear message', async () => {
      const res = await post(body({ type: 'flight' })).expect(503);
      expect((res.body as { message: string }).message).toBe(
        'Flight bookings are not available yet (FLT-19)',
      );
    });

    it('validation and ownership still come first; hotels still work', async () => {
      await post(body({ type: 'flight', bookingId: 'abc' })).expect(400);
      await post(
        body({ type: 'flight', dayId: new Types.ObjectId().toString() }),
      ).expect(404);
      await post(body()).expect(201);
    });
  });
});
