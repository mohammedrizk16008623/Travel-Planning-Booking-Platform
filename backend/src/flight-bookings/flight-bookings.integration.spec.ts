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
import { FlightBookingsController } from './flight-bookings.controller';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightChangeService } from './flight-change.service';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import { SeatSelectionService } from './seat-selection.service';
import { FlightBooking } from './schemas/flight-booking.schema';
import { CAI, DXB, fakeCatalog, flight, HRG } from './testing/flight-fixtures';
import { memoryConnection, memoryModel } from './testing/memory-model';
import type {
  detailView,
  eTicketView,
  summaryView,
} from './flight-booking.view';

type Detail = ReturnType<typeof detailView>;
type ETicket = ReturnType<typeof eTicketView>;
interface MyList {
  group: string;
  items: ReturnType<typeof summaryView>[];
  counts: Record<string, number>;
  meta: Record<string, number>;
}

/**
 * Real guards -> ValidationPipe -> controller -> REAL services, with an
 * in-memory bookings collection and a fake flights adapter. Checks
 * FLT-22, FLT-19, FLT-21, FLT-25, FLT-26 and FLT-23 over HTTP.
 */

const MONA = new Types.ObjectId();
const OMAR = new Types.ObjectId();
const ADMIN = new Types.ObjectId();
const MODERATOR = new Types.ObjectId();

const { userModel, cookieFor, sessions } = sessionUsers({
  [MONA.toString()]: {
    name: 'Mona',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
  },
  [OMAR.toString()]: {
    name: 'Omar',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
  },
  [ADMIN.toString()]: {
    name: 'Admin',
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  },
  [MODERATOR.toString()]: {
    name: 'Karim',
    role: UserRole.AIRLINE_MODERATOR,
    status: UserStatus.ACTIVE,
  },
});

/** 'YYYY-MM-DD', `years` years and `days` days before today (UTC). */
function bornAgo(years: number, days = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const PASSPORT = { passportNumber: 'A1234567', passportExpiry: '2035-01-01' };
const adult = (first = 'Mona', extra: Record<string, unknown> = {}) => ({
  type: 'adult',
  firstName: first,
  lastName: 'Hassan',
  dateOfBirth: '1995-03-14',
  nationality: 'EG',
  ...PASSPORT,
  ...extra,
});
const child = (extra: Record<string, unknown> = {}) => ({
  type: 'child',
  firstName: 'Laila',
  lastName: 'Hassan',
  dateOfBirth: bornAgo(6),
  nationality: 'EG',
  ...PASSPORT,
  ...extra,
});
const infant = (extra: Record<string, unknown> = {}) => ({
  type: 'infant',
  firstName: 'Yara',
  lastName: 'Hassan',
  dateOfBirth: bornAgo(0, 200),
  nationality: 'EG',
  ...PASSPORT,
  ...extra,
});

describe('Flight bookings over HTTP', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let bookingsService: FlightBookingsService;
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
      Promise.resolve({ status: 'Refunded' as const, refundId: 're_123' }),
    ),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [FlightBookingsController],
      providers: [
        FlightBookingsService,
        MyFlightBookingsService,
        FlightChangeService,
        SeatSelectionService,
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
    bookingsService = moduleRef.get(FlightBookingsService);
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

  async function hold(
    user: Types.ObjectId,
    segments: { flightId: string; cabinClass: CabinClass }[],
    passengers = { adults: 1, children: 0, infants: 0 },
  ) {
    return http()
      .post('/api/flight-bookings/hold')
      .set('Cookie', await as(user))
      .send({ segments, passengers });
  }

  async function heldBooking(
    passengers = { adults: 1, children: 0, infants: 0 },
    f = catalog.add(flight()),
  ) {
    const response = await hold(
      MONA,
      [{ flightId: f.id, cabinClass: CabinClass.ECONOMY }],
      passengers,
    );
    expect(response.status).toBe(201);
    return { id: (response.body as { id: string }).id, flight: f };
  }

  async function submit(
    bookingId: string,
    passengers: unknown[],
    user = MONA,
    acceptPolicies: unknown = true,
  ) {
    return http()
      .post('/api/flight-bookings')
      .set('Cookie', await as(user))
      .send({ bookingId, passengers, acceptPolicies });
  }

  async function confirmedBooking(f = catalog.add(flight())) {
    const { id } = await heldBooking(undefined, f);
    expect((await submit(id, [adult()])).status).toBe(201);
    await bookingsService.confirmPayment(id, 'pi_test');
    return id;
  }

  // ==========================================================================
  describe('access', () => {
    it('requires a login', async () => {
      await http().get('/api/flight-bookings').expect(401);
    });

    it('is for registered travellers only (admins and moderators get 403)', async () => {
      for (const user of [ADMIN, MODERATOR]) {
        await http()
          .get('/api/flight-bookings')
          .set('Cookie', await as(user))
          .expect(403);
      }
    });
  });

  // ==========================================================================
  describe('POST /api/flight-bookings/:id/release-hold (FLT-22)', () => {
    it('gives the seats of my unpaid hold back at once', async () => {
      const { id } = await heldBooking();
      const response = await http()
        .post(`/api/flight-bookings/${id}/release-hold`)
        .set('Cookie', await as(MONA));
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ released: true });
      expect(store.rows()[0].status).toBe(FlightBookingStatus.EXPIRED);

      // A second call changes nothing.
      const again = await http()
        .post(`/api/flight-bookings/${id}/release-hold`)
        .set('Cookie', await as(MONA));
      expect(again.body).toEqual({ released: false });
    });

    it('keeps a hold whose payment has started', async () => {
      const { id } = await heldBooking();
      store.rows()[0].paymentStartedAt = new Date();
      const response = await http()
        .post(`/api/flight-bookings/${id}/release-hold`)
        .set('Cookie', await as(MONA));
      expect(response.status).toBe(409);
      expect(store.rows()[0].status).toBe(FlightBookingStatus.PENDING_PAYMENT);
    });
  });

  describe('POST /api/flight-bookings/hold (FLT-22)', () => {
    it('holds seats for 10 minutes as one Pending Payment booking', async () => {
      const f = catalog.add(flight());
      const before = Date.now();
      const response = await hold(
        MONA,
        [{ flightId: f.id, cabinClass: CabinClass.ECONOMY }],
        { adults: 2, children: 1, infants: 1 },
      );

      expect(response.status).toBe(201);
      const body = response.body as Detail;
      expect(body.status).toBe(FlightBookingStatus.PENDING_PAYMENT);
      expect(body.tripType).toBe('one-way');
      // 2 x 5000 + 3750 + 500
      expect(body.price).toMatchObject({
        currency: 'EGP',
        fareTotal: 14250,
        baggageTotal: 0,
        totalPrice: 14250,
      });
      expect(body.policies[0].cancellationTiers).toEqual([
        { hoursBeforeDeparture: 168, refundPercentage: 80 },
        { hoursBeforeDeparture: 24, refundPercentage: 50 },
      ]);
      expect(body.nextStep).toMatch(/passenger details/);
      const expires = new Date(
        body.holdExpiresAt as unknown as string,
      ).getTime();
      expect(expires - before).toBeGreaterThanOrEqual(10 * 60 * 1000 - 1000);
      expect(expires - before).toBeLessThanOrEqual(10 * 60 * 1000 + 5000);
      // The infant takes no seat.
      expect(store.rows()[0].seats).toBe(3);
    });

    it('holds a round trip on both flights at once', async () => {
      const out = catalog.add(flight());
      const back = catalog.add(
        flight({
          origin: DXB,
          destination: CAI,
          flightNumber: 'NP102',
          departsInHours: 24 * 37,
        }),
      );
      const response = await hold(MONA, [
        { flightId: out.id, cabinClass: CabinClass.ECONOMY },
        { flightId: back.id, cabinClass: CabinClass.BUSINESS },
      ]);
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        tripType: 'round-trip',
        price: { fareTotal: 20000 },
      });
    });

    it('never sells more seats than the cabin has; nothing is held on failure', async () => {
      const out = catalog.add(flight()); // Economy capacity 5
      const back = catalog.add(
        flight({ origin: DXB, destination: CAI, departsInHours: 24 * 40 }),
      );
      expect(
        (
          await hold(
            MONA,
            [{ flightId: back.id, cabinClass: CabinClass.ECONOMY }],
            {
              adults: 4,
              children: 0,
              infants: 0,
            },
          )
        ).status,
      ).toBe(201);

      // Outbound has room, return flight only 1 seat left: all or nothing.
      const response = await hold(
        OMAR,
        [
          { flightId: out.id, cabinClass: CabinClass.ECONOMY },
          { flightId: back.id, cabinClass: CabinClass.ECONOMY },
        ],
        { adults: 2, children: 0, infants: 0 },
      );
      expect(response.status).toBe(409);
      expect((response.body as { message: string }).message).toMatch(
        /Only 1 Economy seat/,
      );
      expect(store.rows()).toHaveLength(1);

      // Seats are counted per cabin: Business is still free.
      expect(
        (
          await hold(
            OMAR,
            [{ flightId: back.id, cabinClass: CabinClass.BUSINESS }],
            {
              adults: 2,
              children: 0,
              infants: 0,
            },
          )
        ).status,
      ).toBe(201);
    });

    it('releases the seats of an expired hold', async () => {
      const f = catalog.add(flight());
      const first = await hold(
        MONA,
        [{ flightId: f.id, cabinClass: CabinClass.BUSINESS }],
        { adults: 2, children: 0, infants: 0 },
      );
      const again = () =>
        hold(OMAR, [{ flightId: f.id, cabinClass: CabinClass.BUSINESS }], {
          adults: 1,
          children: 0,
          infants: 0,
        });
      expect((await again()).status).toBe(409);

      store.patch((first.body as { id: string }).id, {
        holdExpiresAt: new Date(Date.now() - 1000),
      });
      expect((await again()).status).toBe(201);
      expect(store.rows()[0].status).toBe(FlightBookingStatus.EXPIRED);
    });

    it.each([
      ['more infants than adults', { adults: 1, children: 0, infants: 2 }],
      ['more than 9 passengers', { adults: 5, children: 5, infants: 0 }],
    ])('rejects %s', async (_label, passengers) => {
      const f = catalog.add(flight());
      const response = await hold(
        MONA,
        [{ flightId: f.id, cabinClass: CabinClass.ECONOMY }],
        passengers,
      );
      expect(response.status).toBe(400);
    });

    it('rejects invalid bodies', async () => {
      const f = catalog.add(flight());
      const bad = [
        { segments: [], passengers: { adults: 1, children: 0, infants: 0 } },
        {
          segments: [{ flightId: f.id, cabinClass: 'Cargo' }],
          passengers: { adults: 1, children: 0, infants: 0 },
        },
        {
          segments: [{ flightId: 'x', cabinClass: 'Economy' }],
          passengers: { adults: 1, children: 0, infants: 0 },
        },
        {
          segments: [{ flightId: f.id, cabinClass: 'Economy' }],
          passengers: { adults: 0, children: 1, infants: 0 },
        },
        {
          segments: [{ flightId: f.id, cabinClass: 'Economy' }],
          passengers: { adults: 1, children: 0, infants: 0 },
          price: 1,
        },
      ];
      for (const body of bad) {
        await http()
          .post('/api/flight-bookings/hold')
          .set('Cookie', await as(MONA))
          .send(body)
          .expect(400);
      }
    });

    it('checks the flights themselves', async () => {
      const ok = catalog.add(flight());
      const soon = catalog.add(flight({ departsInHours: 0.1 }));
      const cancelled = catalog.add(
        flight({ bookable: false, status: 'Cancelled' }),
      );
      const nonPlatformFare = catalog.add(flight({ currency: 'USD' }));
      const wrongWay = catalog.add(
        flight({ origin: CAI, destination: HRG, departsInHours: 24 * 40 }),
      );
      const before = catalog.add(
        flight({ origin: DXB, destination: CAI, departsInHours: 24 * 29 }),
      );
      const E = CabinClass.ECONOMY;
      const cases: [unknown[], number][] = [
        [[{ flightId: new Types.ObjectId().toString(), cabinClass: E }], 404],
        [[{ flightId: soon.id, cabinClass: E }], 400],
        [[{ flightId: cancelled.id, cabinClass: E }], 409],
        [[{ flightId: nonPlatformFare.id, cabinClass: E }], 400],
        [[{ flightId: ok.id, cabinClass: CabinClass.FIRST }], 400],
        [
          [
            { flightId: ok.id, cabinClass: E },
            { flightId: ok.id, cabinClass: E },
          ],
          400,
        ],
        [
          [
            { flightId: ok.id, cabinClass: E },
            { flightId: wrongWay.id, cabinClass: E },
          ],
          400,
        ],
        [
          [
            { flightId: ok.id, cabinClass: E },
            { flightId: before.id, cabinClass: E },
          ],
          400,
        ],
      ];
      for (const [segments, status] of cases) {
        const response = await http()
          .post('/api/flight-bookings/hold')
          .set('Cookie', await as(MONA))
          .send({
            segments,
            passengers: { adults: 1, children: 0, infants: 0 },
          });
        expect([segments, response.status]).toEqual([segments, status]);
      }
      expect(store.rows()).toHaveLength(0);
    });
  });

  // ==========================================================================
  describe('POST /api/flight-bookings (FLT-19, FLT-21)', () => {
    it('adds passengers and bags, records policy acceptance, returns the amount to pay', async () => {
      const { id } = await heldBooking({ adults: 2, children: 1, infants: 1 });
      const response = await submit(id, [
        adult('Mona', { extraBags: 2 }),
        adult('Ali', { extraBags: 1 }),
        child(),
        infant(),
      ]);

      expect(response.status).toBe(201);
      const body = response.body as Detail;
      // 3 extra bags x 800 on the one flight
      expect(body.price).toMatchObject({
        fareTotal: 14250,
        baggageTotal: 2400,
        totalPrice: 16650,
      });
      expect(body.passengers).toHaveLength(4);
      expect(body.passengers[0]).toMatchObject({
        firstName: 'Mona',
        dateOfBirth: '1995-03-14',
        passportNumber: 'A1234567',
        ticketNumber: null,
      });
      expect(body.policiesAcceptedAt).not.toBeNull();
      expect(body.nextStep).toMatch(/Pay/);

      await expect(
        bookingsService.getPayable(MONA.toString(), id),
      ).resolves.toMatchObject({ amount: 16650, currency: 'EGP' });
    });

    it('records the extra bags weight within the kg per bag (FLT-19)', async () => {
      const { id } = await heldBooking();
      const response = await submit(id, [
        adult('Mona', { extraBags: 2, extraBagsWeightKg: 46 }),
      ]);
      expect(response.status).toBe(201);
      expect((response.body as Detail).passengers[0]).toMatchObject({
        extraBags: 2,
        extraBagsWeightKg: 46,
      });
    });

    it('can be sent again to correct the details while the hold is active', async () => {
      const { id } = await heldBooking();
      expect((await submit(id, [adult('Mona', { extraBags: 2 })])).status).toBe(
        201,
      );
      const again = await submit(id, [adult('Mona', { extraBags: 0 })]);
      expect(again.status).toBe(201);
      expect(
        (again.body as { price: { totalPrice: number } }).price.totalPrice,
      ).toBe(5000);
    });

    it('requires the policies to be accepted', async () => {
      const { id } = await heldBooking();
      expect((await submit(id, [adult()], MONA, false)).status).toBe(400);
      await http()
        .post('/api/flight-bookings')
        .set('Cookie', await as(MONA))
        .send({ bookingId: id, passengers: [adult()] })
        .expect(400);
      await expect(
        bookingsService.getPayable(MONA.toString(), id),
      ).rejects.toThrow(/passenger details/);
    });

    it.each([
      ['counts that differ from the hold', [adult(), adult('Ali')]],
      ['a child declared as adult', [{ ...child(), type: 'adult' }]],
      ['an adult declared as child', [{ ...adult(), type: 'child' }]],
      [
        'a birth date in the future',
        [adult('Mona', { dateOfBirth: '2099-01-01' })],
      ],
      ['an impossible date', [adult('Mona', { dateOfBirth: '1995-02-30' })]],
      [
        'no passport on an international trip',
        [
          adult('Mona', {
            passportNumber: undefined,
            passportExpiry: undefined,
          }),
        ],
      ],
      [
        'a passport expiring during the trip',
        [adult('Mona', { passportExpiry: bornAgo(-0, -1) })],
      ],
      [
        'a passport number without expiry',
        [adult('Mona', { passportExpiry: undefined })],
      ],
      ['too many extra bags', [adult('Mona', { extraBags: 3 })]],
      [
        'extra bags heavier than the kg per bag',
        [adult('Mona', { extraBags: 1, extraBagsWeightKg: 23.5 })],
      ],
      [
        'a bag weight without an extra bag',
        [adult('Mona', { extraBags: 0, extraBagsWeightKg: 5 })],
      ],
      ['a bad nationality', [adult('Mona', { nationality: 'XX' })]],
      ['digits in a name', [adult('M0na')]],
      ['unknown fields', [adult('Mona', { seat: '12A' })]],
    ])('rejects %s', async (_label, passengers) => {
      const { id } = await heldBooking();
      const response = await submit(id, passengers);
      expect(response.status).toBe(400);
      expect(store.rows()[0].detailsSubmittedAt).toBeNull();
    });

    it('rejects bags for infants and the same person twice', async () => {
      const { id } = await heldBooking({ adults: 2, children: 0, infants: 1 });
      expect(
        (await submit(id, [adult(), adult('Ali'), infant({ extraBags: 1 })]))
          .status,
      ).toBe(400);
      expect((await submit(id, [adult(), adult(), infant()])).status).toBe(400);
    });

    it('takes an ID without an expiry date inside one country, but not no ID', async () => {
      const f = catalog.add(flight({ destination: HRG }));
      const { id } = await heldBooking(undefined, f);
      const none = await submit(id, [
        adult('Mona', { passportNumber: undefined, passportExpiry: undefined }),
      ]);
      expect(none.status).toBe(400);
      expect((none.body as { message: string }).message).toMatch(
        /passport or ID number is required/,
      );
      const response = await submit(id, [
        adult('Mona', {
          passportNumber: '29501011234567',
          passportExpiry: undefined,
        }),
      ]);
      expect(response.status).toBe(201);
    });

    it("answers 404 for someone else's booking and 409 once the hold expired", async () => {
      const { id } = await heldBooking();
      expect((await submit(id, [adult()], OMAR)).status).toBe(404);

      store.patch(id, { holdExpiresAt: new Date(Date.now() - 1) });
      const expired = await submit(id, [adult()]);
      expect(expired.status).toBe(409);
      expect((expired.body as { message: string }).message).toMatch(/expired/);
    });
  });

  // ==========================================================================
  describe('payment confirmation (called by the payments module)', () => {
    it('confirms, issues a reference and ticket numbers, and notifies the user', async () => {
      const { id } = await heldBooking({ adults: 2, children: 0, infants: 0 });
      await submit(id, [adult(), adult('Ali')]);

      const confirmed = await bookingsService.confirmPayment(id, 'pi_1');
      expect(confirmed.status).toBe(FlightBookingStatus.CONFIRMED);
      expect(confirmed.bookingReference).toMatch(/^[A-Z2-9]{6}$/);
      const tickets = confirmed.passengers.map((p) => p.ticketNumber);
      expect(tickets.every((t) => /^\d{13}$/.test(t ?? ''))).toBe(true);
      expect(new Set(tickets).size).toBe(2);
      expect(store.rows()[0].paymentId).toBe('pi_1');
      expect(notifications.notify).toHaveBeenCalledWith(
        MONA.toString(),
        expect.objectContaining({
          type: 'flight_booking_confirmed',
          data: {
            bookingId: id,
            bookingReference: confirmed.bookingReference,
            confirmationPath: `/flight-bookings/${id}/confirmation`,
          },
        }),
        expect.objectContaining({
          dedupeKey: expect.stringMatching(
            /^flight_booking_confirmed:/,
          ) as unknown,
        }),
      );

      // A webhook retry changes nothing.
      const again = await bookingsService.confirmPayment(id, 'pi_1');
      expect(again.bookingReference).toBe(confirmed.bookingReference);
      expect(notifications.notify).toHaveBeenCalledTimes(1);
    });

    it('refuses an expired hold or a booking without details', async () => {
      const { id } = await heldBooking();
      await expect(bookingsService.confirmPayment(id)).rejects.toThrow(
        /never submitted/,
      );
      await submit(id, [adult()]);
      store.patch(id, { holdExpiresAt: new Date(Date.now() - 1) });
      await expect(bookingsService.confirmPayment(id)).rejects.toThrow(
        /no longer awaiting payment/,
      );
    });

    it('releaseHold frees the seats at once after a failed payment', async () => {
      const f = catalog.add(flight());
      const first = await hold(
        MONA,
        [{ flightId: f.id, cabinClass: CabinClass.BUSINESS }],
        { adults: 2, children: 0, infants: 0 },
      );
      await expect(
        bookingsService.releaseHold((first.body as { id: string }).id),
      ).resolves.toBe(true);
      expect(
        (
          await hold(
            OMAR,
            [{ flightId: f.id, cabinClass: CabinClass.BUSINESS }],
            {
              adults: 2,
              children: 0,
              infants: 0,
            },
          )
        ).status,
      ).toBe(201);
    });

    it('reports seats taken per flight and cabin for flight search', async () => {
      const f = catalog.add(flight());
      await heldBooking({ adults: 2, children: 1, infants: 1 }, f);
      await expect(bookingsService.seatsTakenByFlight([f.id])).resolves.toEqual(
        { [f.id]: { Economy: 3 } },
      );
    });
  });

  // ==========================================================================
  describe('GET /api/flight-bookings and /:id (FLT-25)', () => {
    it('groups my bookings and paginates by 10', async () => {
      const f = catalog.add(
        flight({
          cabins: flight().cabins.map((c) => ({ ...c, capacity: 50 })),
        }),
      );
      for (let i = 0; i < 11; i++) await confirmedBooking(f);
      await heldBooking(undefined, f);
      // Omar's booking is not mine.
      await hold(OMAR, [{ flightId: f.id, cabinClass: CabinClass.ECONOMY }]);

      const cookie = await as(MONA);
      const upcoming = await http()
        .get('/api/flight-bookings')
        .set('Cookie', cookie)
        .expect(200);
      const body = upcoming.body as MyList;
      expect(body.group).toBe('upcoming');
      expect(body.items).toHaveLength(10);
      expect(body.items[0]).toMatchObject({
        status: 'Confirmed',
        route: 'CAI - DXB',
        tripType: 'one-way',
      });
      expect(body.items[0].cabinClasses).toHaveLength(1);
      expect(body.counts).toEqual({
        upcoming: 11,
        pending: 1,
        past: 0,
        cancelled: 0,
      });
      expect(body.meta).toEqual({
        page: 1,
        pageSize: 10,
        totalItems: 11,
        totalPages: 2,
      });

      const page2 = await http()
        .get('/api/flight-bookings?page=2')
        .set('Cookie', cookie)
        .expect(200);
      expect((page2.body as { items: unknown[] }).items).toHaveLength(1);

      const pending = await http()
        .get('/api/flight-bookings?group=pending')
        .set('Cookie', cookie)
        .expect(200);
      expect(
        (pending.body as { items: { holdExpiresAt: string }[] }).items[0]
          .holdExpiresAt,
      ).toBeTruthy();

      await http()
        .get('/api/flight-bookings?group=all')
        .set('Cookie', cookie)
        .expect(400);
    });

    it('moves landed bookings to past and shows a stale hold as Expired', async () => {
      const id = await confirmedBooking();
      const { id: holdId } = await heldBooking();
      store.patch(id, { arrivalTime: new Date(Date.now() - 1000) });
      store.patch(holdId, { holdExpiresAt: new Date(Date.now() - 1000) });

      const response = await http()
        .get('/api/flight-bookings?group=past')
        .set('Cookie', await as(MONA))
        .expect(200);
      expect((response.body as { counts: unknown }).counts).toEqual({
        upcoming: 0,
        pending: 1,
        past: 1,
        cancelled: 0,
      });
      expect(store.rows().find((r) => r._id.equals(holdId))?.status).toBe(
        FlightBookingStatus.EXPIRED,
      );
    });

    it('shows one booking to its owner only', async () => {
      const { id } = await heldBooking();
      await http()
        .get(`/api/flight-bookings/${id}`)
        .set('Cookie', await as(MONA))
        .expect(200);
      await http()
        .get(`/api/flight-bookings/${id}`)
        .set('Cookie', await as(OMAR))
        .expect(404);
      await http()
        .get('/api/flight-bookings/nope')
        .set('Cookie', await as(MONA))
        .expect(400);
    });
  });

  // ==========================================================================
  describe('flight confirmation and e-ticket (FLT-23)', () => {
    it('shows current local airport times and passenger ticket numbers', async () => {
      const f = catalog.add(
        flight({
          departureTime: new Date('2030-03-10T19:00:00Z'),
          arrivalTime: new Date('2030-03-10T22:30:00Z'),
        }),
      );
      const id = await confirmedBooking(f);
      catalog.add({
        ...f,
        departureTime: new Date('2030-03-10T20:00:00Z'),
        arrivalTime: new Date('2030-03-10T23:30:00Z'),
      });

      const response = await http()
        .get(`/api/flight-bookings/${id}/confirmation`)
        .set('Cookie', await as(MONA))
        .expect(200);
      const { status, ticket: body } = response.body as {
        status: FlightBookingStatus;
        ticket: ETicket;
      };
      expect(status).toBe(FlightBookingStatus.CONFIRMED);
      expect(body.bookingReference).toMatch(/^[A-Z2-9]{6}$/);
      expect(body.passengers[0]).toMatchObject({
        name: 'Mona Hassan',
        ticketNumber: expect.stringMatching(/^\d{13}$/) as string,
      });
      expect(body.passengers[0]).not.toHaveProperty('passportNumber');
      expect(body.flights[0].departureLocal).toEqual({
        date: '2030-03-10',
        time: '22:00',
        utcOffset: '+02:00',
        timeZone: 'Africa/Cairo',
      });
      expect(body.flights[0].arrivalLocal).toEqual({
        date: '2030-03-11',
        time: '03:30',
        utcOffset: '+04:00',
        timeZone: 'Asia/Dubai',
      });
      expect(body.flights[0].baggageAllowance).toEqual({
        includedBags: 1,
        maxKgPerBag: 23,
      });
    });

    it('downloads a private PDF attachment for the booking owner', async () => {
      const id = await confirmedBooking();
      const response = await http()
        .get(`/api/flight-bookings/${id}/e-ticket`)
        .set('Cookie', await as(MONA))
        .buffer(true)
        .parse((response, callback) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => callback(null, Buffer.concat(chunks)));
        })
        .expect(200)
        .expect('Content-Type', 'application/pdf')
        .expect('Cache-Control', 'private, no-store')
        .expect(
          'Content-Disposition',
          /^attachment; filename="e-ticket-[A-Z2-9]{6}\.pdf"$/,
        );
      const pdf = response.body as Buffer;
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.subarray(-10).toString()).toContain('%%EOF');
    });

    it('shows the hold without a ticket before payment', async () => {
      const { id } = await heldBooking();
      await http()
        .get(`/api/flight-bookings/${id}/confirmation`)
        .set('Cookie', await as(MONA))
        .expect(200, { status: 'Pending Payment', ticket: null });
      await http()
        .get(`/api/flight-bookings/${id}/e-ticket`)
        .set('Cookie', await as(MONA))
        .expect(409);
    });

    it.each(['confirmation', 'e-ticket'])(
      'requires the booking owner on %s',
      async (endpoint) => {
        const id = await confirmedBooking();
        const path = `/api/flight-bookings/${id}/${endpoint}`;
        await http().get(path).expect(401);
        await http()
          .get(path)
          .set('Cookie', await as(OMAR))
          .expect(404);
      },
    );
  });

  // ==========================================================================
  describe('POST /api/flight-bookings/:id/cancel (FLT-26)', () => {
    it('refunds by the airline tiers, frees the seats and notifies', async () => {
      // 100 hours before departure: the 24 h tier (50 %) applies.
      const f = catalog.add(flight({ departsInHours: 100 }));
      const id = await confirmedBooking(f);
      const cookie = await as(MONA);

      const preview = await http()
        .get(`/api/flight-bookings/${id}/cancellation-preview`)
        .set('Cookie', cookie)
        .expect(200);
      expect(preview.body).toMatchObject({
        totalPaid: 5000,
        refundAmount: 2500,
        refundPercentage: 50,
      });

      const response = await http()
        .post(`/api/flight-bookings/${id}/cancel`)
        .set('Cookie', cookie)
        .expect(200);
      expect(response.body).toMatchObject({
        status: 'Cancelled',
        cancellation: {
          cancelledBy: 'user',
          refundAmount: 2500,
          refundPercentage: 50,
          refundStatus: 'Refunded',
        },
      });
      expect(refunds.issueRefund).toHaveBeenCalledWith({
        bookingId: id,
        userId: MONA.toString(),
        amount: 2500,
      });
      expect(notifications.notify).toHaveBeenLastCalledWith(
        MONA.toString(),
        expect.objectContaining({ type: 'flight_booking_cancelled' }),
        expect.objectContaining({
          dedupeKey: expect.stringMatching(
            /^flight_booking_cancelled:/,
          ) as unknown,
        }),
      );
      await expect(
        bookingsService.seatsTaken(f.id, CabinClass.ECONOMY),
      ).resolves.toBe(0);

      // Not twice.
      await http()
        .post(`/api/flight-bookings/${id}/cancel`)
        .set('Cookie', cookie)
        .expect(400);
    });

    it('uses the outbound tier on the entire round trip', async () => {
      const outbound = catalog.add(flight({ departsInHours: 100 }));
      const inbound = catalog.add(
        flight({
          origin: DXB,
          destination: CAI,
          departsInHours: 190,
          cancellationTiers: [
            { hoursBeforeDeparture: 24, refundPercentage: 100 },
          ],
        }),
      );
      const held = await hold(
        MONA,
        [outbound, inbound].map((f) => ({
          flightId: f.id,
          cabinClass: CabinClass.ECONOMY,
        })),
      );
      expect(held.status).toBe(201);
      const { id } = held.body as Detail;
      expect((await submit(id, [adult()])).status).toBe(201);
      await bookingsService.confirmPayment(id, 'pi_round_trip');
      const cookie = await as(MONA);

      const preview = await http()
        .get(`/api/flight-bookings/${id}/cancellation-preview`)
        .set('Cookie', cookie)
        .expect(200);
      expect(preview.body).toMatchObject({
        totalPaid: 10000,
        refundAmount: 5000,
        refundPercentage: 50,
        segments: [
          { refundPercentage: 50, refundAmount: 2500 },
          { refundPercentage: 50, refundAmount: 2500 },
        ],
      });

      const cancellation = await http()
        .post(`/api/flight-bookings/${id}/cancel`)
        .set('Cookie', cookie)
        .expect(200);
      expect(cancellation.body).toMatchObject({
        cancellation: { refundAmount: 5000, refundPercentage: 50 },
      });
    });

    it('gives no refund when no tier applies, and asks no refund for 0', async () => {
      const f = catalog.add(flight({ departsInHours: 10 }));
      const id = await confirmedBooking(f);
      const response = await http()
        .post(`/api/flight-bookings/${id}/cancel`)
        .set('Cookie', await as(MONA))
        .expect(200);
      expect(response.body).toMatchObject({
        cancellation: { refundAmount: 0, refundStatus: 'None' },
      });
      expect(refunds.issueRefund).not.toHaveBeenCalled();
    });

    it('cannot cancel a hold, a departed booking, or someone else’s', async () => {
      const { id: holdId } = await heldBooking();
      const cookie = await as(MONA);
      await http()
        .post(`/api/flight-bookings/${holdId}/cancel`)
        .set('Cookie', cookie)
        .expect(400);

      const id = await confirmedBooking();
      await http()
        .post(`/api/flight-bookings/${id}/cancel`)
        .set('Cookie', await as(OMAR))
        .expect(404);

      store.patch(id, { departureTime: new Date(Date.now() - 1000) });
      await http()
        .post(`/api/flight-bookings/${id}/cancel`)
        .set('Cookie', cookie)
        .expect(400);
    });
  });
});

describe('Flight bookings without the flights module', () => {
  it('answers 503 for a hold', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        FlightBookingsService,
        { provide: NotificationsService, useValue: {} },
        FlightNotifier,
        {
          provide: getModelToken(FlightBooking.name),
          useValue: memoryModel().model,
        },
        { provide: getConnectionToken(), useValue: memoryConnection() },
      ],
    }).compile();
    const service = moduleRef.get(FlightBookingsService);
    await expect(
      service.createHold(new Types.ObjectId().toString(), {
        segments: [
          {
            flightId: new Types.ObjectId().toString(),
            cabinClass: CabinClass.ECONOMY,
          },
        ],
        passengers: { adults: 1, children: 0, infants: 0 },
      }),
    ).rejects.toMatchObject({ status: 503 });
  });
});
