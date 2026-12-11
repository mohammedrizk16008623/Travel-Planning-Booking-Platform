import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { NotificationsService } from '../notifications/notifications.service';
import { FlightNotifier } from './flight-notifier';
import { sessionUsers } from './testing/session-users';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AirlineFlightBookingsService } from './airline-flight-bookings.service';
import { AirlineFlightsController } from './airline-flights.controller';
import { csvCell } from './csv';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  CabinClass,
  FLIGHT_REFUND_PORT,
  FlightBookingStatus,
} from './flight-bookings.constants';
import { FlightBookingsService } from './flight-bookings.service';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import { FlightBooking } from './schemas/flight-booking.schema';
import {
  AIRLINE_MODERATOR_ID,
  CAI,
  DXB,
  fakeCatalog,
  flight,
} from './testing/flight-fixtures';
import { memoryConnection, memoryModel } from './testing/memory-model';

/**
 * FLT-06 and FLT-29 over HTTP: real guards, ValidationPipe, controller and
 * services, with in-memory bookings and a fake flights adapter. Bookings
 * are created through the real booking service.
 */

const MODERATOR = new Types.ObjectId(AIRLINE_MODERATOR_ID);
const OTHER_MODERATOR = new Types.ObjectId();
const MONA = new Types.ObjectId();
const OMAR = new Types.ObjectId();

const { userModel, cookieFor, sessions } = sessionUsers({
  [MODERATOR.toString()]: {
    name: 'Karim',
    role: UserRole.AIRLINE_MODERATOR,
    status: UserStatus.ACTIVE,
  },
  [OTHER_MODERATOR.toString()]: {
    name: 'Hany',
    role: UserRole.AIRLINE_MODERATOR,
    status: UserStatus.ACTIVE,
  },
  [MONA.toString()]: {
    name: 'Mona',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
  },
});

const passenger = (
  firstName: string,
  lastName: string,
  extra: Record<string, unknown> = {},
) => ({
  type: 'adult',
  firstName,
  lastName,
  dateOfBirth: '1990-01-01',
  nationality: 'EG',
  passportNumber: 'A1234567',
  passportExpiry: '2035-01-01',
  extraBags: 0,
  ...extra,
});

interface ListBody {
  flight: { flightNumber: string; status: string };
  seats: {
    cabinClass: string;
    capacity: number;
    taken: number;
    left: number;
  }[];
  items: {
    status: string;
    cabinClass: string;
    passengers: { lastName: string }[];
    amountForThisFlight: number;
  }[];
  meta: { totalItems: number; totalPages: number };
}

describe('Airline flight routes over HTTP', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let bookings: FlightBookingsService;
  const store = memoryModel({
    passengers: [],
    detailsSubmittedAt: null,
    policiesAcceptedAt: null,
    refundStatus: 'None',
    baggageTotal: 0,
  });
  const catalog = fakeCatalog();
  const notifications = {
    notify: jest.fn(() => Promise.resolve()),
  };
  const refunds = {
    issueRefund: jest.fn(() =>
      Promise.resolve({ status: 'Refunded' as const, refundId: 're_1' }),
    ),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [AirlineFlightsController],
      providers: [
        FlightBookingsService,
        MyFlightBookingsService,
        AirlineFlightBookingsService,
        AuthService,
        { provide: AccountActivityService, useValue: { record: jest.fn() } },
        {
          provide: EmailVerificationService,
          useValue: { createChallenge: () => undefined },
        },
        JwtAuthGuard,
        RolesGuard,
        { provide: FLIGHT_CATALOG_PORT, useValue: catalog.port },
        { provide: FLIGHT_REFUND_PORT, useValue: refunds },
        { provide: NotificationsService, useValue: notifications },
        FlightNotifier,
        { provide: getModelToken(FlightBooking.name), useValue: store.model },
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getConnectionToken(), useValue: memoryConnection() },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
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
    bookings = moduleRef.get(FlightBookingsService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    store.reset();
    catalog.reset();
    sessions.clear();
  });

  const http = () => request(app.getHttpServer());
  const as = (user: Types.ObjectId) => cookieFor(jwt, user);

  /** A held booking made through the real service. */
  async function held(
    flightIds: string[],
    user = MONA,
    adults = 1,
    cabinClass = CabinClass.ECONOMY,
  ) {
    const view = await bookings.createHold(user.toString(), {
      segments: flightIds.map((flightId) => ({ flightId, cabinClass })),
      passengers: { adults, children: 0, infants: 0 },
    });
    return view.id;
  }

  /** A Confirmed booking with the given passengers. */
  async function confirmed(
    flightIds: string[],
    people: ReturnType<typeof passenger>[],
    user = MONA,
  ) {
    const id = await held(flightIds, user, people.length);
    await bookings.submitDetails(user.toString(), {
      bookingId: id,
      passengers: people as never,
      acceptPolicies: true,
    });
    await bookings.confirmPayment(id, 'pi_test');
    return id;
  }

  // ==========================================================================
  describe('access', () => {
    it('is for airline moderators only', async () => {
      const f = catalog.add(flight());
      await http().get(`/api/flights/${f.id}/bookings`).expect(401);
      await http()
        .get(`/api/flights/${f.id}/bookings`)
        .set('Cookie', await as(MONA))
        .expect(403);
    });

    it("refuses another airline's flight", async () => {
      const f = catalog.add(flight());
      const cookie = await as(OTHER_MODERATOR);
      await http()
        .get(`/api/flights/${f.id}/bookings`)
        .set('Cookie', cookie)
        .expect(403);
      await http()
        .get(`/api/flights/${f.id}/passengers/export`)
        .set('Cookie', cookie)
        .expect(403);
      await http()
        .post(`/api/flights/${f.id}/cancel`)
        .set('Cookie', cookie)
        .expect(403);
      expect(catalog.markFlightCancelled).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown flight and 400 for a bad id', async () => {
      const cookie = await as(MODERATOR);
      await http()
        .get(`/api/flights/${new Types.ObjectId().toString()}/bookings`)
        .set('Cookie', cookie)
        .expect(404);
      await http()
        .get('/api/flights/nope/bookings')
        .set('Cookie', cookie)
        .expect(400);
    });
  });

  // ==========================================================================
  describe('POST /api/flights/:id/cancel (FLT-06)', () => {
    it('cancels and fully refunds bookings, releases holds, notifies everyone', async () => {
      const out = catalog.add(flight());
      const back = catalog.add(
        flight({
          origin: DXB,
          destination: CAI,
          flightNumber: 'NP102',
          departsInHours: 24 * 37,
        }),
      );
      const roundTrip = await confirmed(
        [out.id, back.id],
        [passenger('Mona', 'Hassan', { extraBags: 1 })],
      );
      const oneWay = await confirmed([out.id], [passenger('Ali', 'Said')]);
      const otherFlight = await confirmed(
        [back.id],
        [passenger('Sara', 'Adel')],
      );
      await held([out.id], OMAR, 2);

      const response = await http()
        .post(`/api/flights/${out.id}/cancel`)
        .set('Cookie', await as(MODERATOR))
        .send({ reason: '  Aircraft maintenance ' })
        .expect(200);

      // Round trip: 5000 + 5000 fares + 2 x 800 bag = 11600; one-way 5000.
      expect(response.body).toEqual({
        flightId: out.id,
        flightNumber: 'NP101',
        status: 'Cancelled',
        reason: 'Aircraft maintenance',
        cancelledBookings: 2,
        releasedHolds: 1,
        refundTotal: 16600,
        currency: 'EGP',
      });
      expect(catalog.markFlightCancelled).toHaveBeenCalledWith(out.id);

      const byId = (id: string) =>
        store.rows().find((r) => r._id.toString() === id)!;
      expect(byId(roundTrip)).toMatchObject({
        status: FlightBookingStatus.CANCELLED,
        cancelledBy: 'airline',
        cancellationReason: 'Aircraft maintenance',
        refundPercentage: 100,
        refundAmount: 11600,
        refundStatus: 'Refunded',
      });
      expect(byId(oneWay).status).toBe(FlightBookingStatus.CANCELLED);
      expect(byId(otherFlight).status).toBe(FlightBookingStatus.CONFIRMED);
      expect(
        store.rows().filter((r) => r.status === FlightBookingStatus.EXPIRED),
      ).toHaveLength(1);
      await expect(
        bookings.seatsTaken(out.id, CabinClass.ECONOMY),
      ).resolves.toBe(0);

      expect(refunds.issueRefund).toHaveBeenCalledTimes(2);
      expect(notifications.notify).toHaveBeenCalledTimes(
        3 /* confirmations */ + 2 /* cancellations */ + 1 /* released hold */,
      );
      expect(notifications.notify).toHaveBeenLastCalledWith(
        MONA.toString(),
        expect.objectContaining({
          type: 'flight_cancelled',
          message: expect.stringContaining('Aircraft maintenance') as string,
        }),
        expect.objectContaining({
          dedupeKey: expect.stringMatching(/^flight_cancelled:/) as unknown,
        }),
      );
      expect(notifications.notify).toHaveBeenCalledWith(
        OMAR.toString(),
        expect.objectContaining({ type: 'flight_cancelled' }),
        expect.objectContaining({
          dedupeKey: expect.stringMatching(/^flight_cancelled:/) as unknown,
        }),
      );

      // Calling again changes nothing and refunds nothing twice.
      const again = await http()
        .post(`/api/flights/${out.id}/cancel`)
        .set('Cookie', await as(MODERATOR))
        .expect(200);
      expect(again.body).toMatchObject({
        cancelledBookings: 0,
        refundTotal: 0,
      });
      expect(refunds.issueRefund).toHaveBeenCalledTimes(2);
    });

    it('refunds the whole booking even when one flight has flown', async () => {
      const out = catalog.add(flight());
      const back = catalog.add(
        flight({ origin: DXB, destination: CAI, departsInHours: 24 * 37 }),
      );
      const id = await confirmed(
        [out.id, back.id],
        [passenger('Mona', 'Hassan')],
      );
      // The outbound flight has flown; the return flight is cancelled.
      const outbound = store.rows()[0].segments as { departureTime: Date }[];
      outbound[0].departureTime = new Date(Date.now() - 1000);

      await http()
        .post(`/api/flights/${back.id}/cancel`)
        .set('Cookie', await as(MODERATOR))
        .expect(200);
      expect(store.rows().find((r) => r._id.toString() === id)).toMatchObject({
        refundAmount: 10000,
        refundPercentage: 100,
      });
    });

    it('cannot cancel a flight that has departed', async () => {
      const f = catalog.add(flight({ departsInHours: -1 }));
      await http()
        .post(`/api/flights/${f.id}/cancel`)
        .set('Cookie', await as(MODERATOR))
        .expect(400);
      expect(catalog.markFlightCancelled).not.toHaveBeenCalled();
    });

    it('validates the reason', async () => {
      const f = catalog.add(flight());
      const cookie = await as(MODERATOR);
      for (const body of [
        { reason: '' },
        { reason: 'x'.repeat(501) },
        { refund: 50 },
      ]) {
        await http()
          .post(`/api/flights/${f.id}/cancel`)
          .set('Cookie', cookie)
          .send(body)
          .expect(400);
      }
    });
  });

  // ==========================================================================
  describe('GET /api/flights/:id/bookings (FLT-29)', () => {
    it('lists the bookings with seats per cabin, 10 a page', async () => {
      const f = catalog.add(
        flight({
          cabins: flight().cabins.map((c) => ({ ...c, capacity: 40 })),
        }),
      );
      for (let i = 0; i < 11; i++) {
        await confirmed([f.id], [passenger('Ali', `Said`)]);
      }
      await held([f.id], OMAR, 2);
      const expired = await held([f.id], OMAR, 1);
      store.patch(expired, { holdExpiresAt: new Date(Date.now() - 1) });

      const cookie = await as(MODERATOR);
      const response = await http()
        .get(`/api/flights/${f.id}/bookings`)
        .set('Cookie', cookie)
        .expect(200);
      const body = response.body as ListBody;
      expect(body.flight).toMatchObject({
        flightNumber: 'NP101',
        status: 'Scheduled',
      });
      expect(body.seats[0]).toEqual({
        cabinClass: 'Economy',
        capacity: 40,
        taken: 13,
        left: 27,
      });
      expect(body.items).toHaveLength(10);
      expect(body.items[0]).toMatchObject({
        status: 'Pending Payment',
        cabinClass: 'Economy',
        amountForThisFlight: 10000,
      });
      expect(body.meta).toMatchObject({ totalItems: 12, totalPages: 2 });

      const onlyExpired = await http()
        .get(`/api/flights/${f.id}/bookings?status=Expired&page=1`)
        .set('Cookie', cookie)
        .expect(200);
      expect((onlyExpired.body as ListBody).meta.totalItems).toBe(1);

      await http()
        .get(`/api/flights/${f.id}/bookings?status=Lost`)
        .set('Cookie', cookie)
        .expect(400);
      await http()
        .get(`/api/flights/${f.id}/bookings?page=0`)
        .set('Cookie', cookie)
        .expect(400);
    });
  });

  // ==========================================================================
  describe('GET /api/flights/:id/passengers/export (FLT-29)', () => {
    it('downloads the ticketed passengers as CSV, sorted by name', async () => {
      const f = catalog.add(
        flight({ departureTime: new Date('2030-03-10T20:00:00Z') }),
      );
      await confirmed(
        [f.id],
        [
          passenger('Zeina', 'Adel'),
          passenger('Mona', 'Hassan', { extraBags: 2 }),
        ],
      );
      await held([f.id], OMAR, 1); // not ticketed: not exported

      const response = await http()
        .get(`/api/flights/${f.id}/passengers/export`)
        .set('Cookie', await as(MODERATOR))
        .expect(200);
      expect(response.headers['content-type']).toMatch(/^text\/csv/);
      expect(response.headers['content-disposition']).toBe(
        'attachment; filename="passengers-NP101-2030-03-10.csv"',
      );
      // UTF-8 byte order mark first, for Excel.
      expect(response.text.charCodeAt(0)).toBe(0xfeff);
      const lines = response.text.slice(1).split(String.fromCharCode(13, 10));
      expect(lines[0]).toBe(
        '"Booking Reference","Ticket Number","Last Name","First Name","Passenger Type","Date of Birth","Nationality","Passport Number","Passport Expiry","Cabin Class","Included Bags","Extra Bags","Extra Bags Weight (kg)"',
      );
      expect(lines.slice(1).map((l) => l.split(',')[2])).toEqual([
        '"Adel"',
        '"Hassan"',
      ]);
      expect(lines[2]).toMatch(
        /^"[A-Z2-9]{6}","\d{13}","Hassan","Mona","adult","1990-01-01","EG","A1234567","2035-01-01","Economy","1","2",""$/,
      );
    });

    it('neutralises formulas and quotes in cells', () => {
      expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
      expect(csvCell('+20')).toBe(`"'+20"`);
      expect(csvCell('a,b')).toBe('"a,b"');
      expect(csvCell(null)).toBe('""');
      expect(csvCell(3)).toBe('"3"');
    });
  });
});

describe('Airline flight routes without the flights module', () => {
  it('answers 503', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AirlineFlightBookingsService,
        { provide: FlightBookingsService, useValue: {} },
        { provide: MyFlightBookingsService, useValue: {} },
        { provide: NotificationsService, useValue: {} },
        FlightNotifier,
        {
          provide: getModelToken(FlightBooking.name),
          useValue: memoryModel().model,
        },
      ],
    }).compile();
    const service = moduleRef.get(AirlineFlightBookingsService);
    await expect(
      service.cancelFlight(
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
        {},
      ),
    ).rejects.toMatchObject({ status: 503 });
  });
});
