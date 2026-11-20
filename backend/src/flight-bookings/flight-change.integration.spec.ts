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
import type { FlightForBooking } from './flight-catalog.port';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import { SeatSelectionService } from './seat-selection.service';
import { FlightBooking } from './schemas/flight-booking.schema';
import type { BookedSegment } from './schemas/flight-booking.schema';
import { CAI, DXB, fakeCatalog, flight, HRG } from './testing/flight-fixtures';
import { memoryConnection, memoryModel } from './testing/memory-model';
import type { detailView, FlightTicket } from './flight-booking.view';

type Detail = ReturnType<typeof detailView>;
interface ChangeResult {
  result: 'changed' | 'awaiting_payment';
  amountDue: number;
  refundAmount: number;
  currency: string;
  expiresAt: string | null;
  booking: Detail;
}

/**
 * FLT-27 over HTTP: real guards, ValidationPipe, controller and services,
 * with an in-memory bookings collection and a fake flights adapter.
 */

const MONA = new Types.ObjectId();
const OMAR = new Types.ObjectId();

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
});

const DAY = 24;

/** 'YYYY-MM-DD', `years` years and `days` days before today (UTC). */
function bornAgo(years: number, days = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const PASSPORT = { passportNumber: 'A1234567', passportExpiry: '2035-01-01' };
const adult = (extra: Record<string, unknown> = {}) => ({
  type: 'adult',
  firstName: 'Mona',
  lastName: 'Hassan',
  dateOfBirth: '1995-03-14',
  nationality: 'EG',
  ...PASSPORT,
  ...extra,
});

/** A flight whose economy cabin has another adult fare and/or capacity. */
function economy(
  adultFare: number,
  overrides: Partial<FlightForBooking> & { departsInHours?: number } = {},
  capacity = 5,
) {
  const base = flight(overrides);
  return {
    ...base,
    cabins: base.cabins.map((c) =>
      c.cabinClass === CabinClass.ECONOMY
        ? { ...c, capacity, fares: { ...c.fares, adult: adultFare } }
        : c,
    ),
  };
}

describe('Change a booked flight over HTTP (FLT-27)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let bookingsService: FlightBookingsService;
  let changeService: FlightChangeService;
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
      Promise.resolve({ status: 'Refunded' as const, refundId: 're_chg' }),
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
    changeService = moduleRef.get(FlightChangeService);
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

  /** Holds, submits and pays a booking; returns its id. */
  async function confirmedBooking(
    flights: FlightForBooking[],
    passengers: Record<string, unknown>[] = [adult()],
    user = MONA,
    counts = { adults: passengers.length, children: 0, infants: 0 },
  ) {
    const held = await http()
      .post('/api/flight-bookings/hold')
      .set('Cookie', await as(user))
      .send({
        segments: flights.map((f) => ({
          flightId: f.id,
          cabinClass: CabinClass.ECONOMY,
        })),
        passengers: counts,
      });
    expect(held.status).toBe(201);
    const id = (held.body as { id: string }).id;
    const submitted = await http()
      .post('/api/flight-bookings')
      .set('Cookie', await as(user))
      .send({ bookingId: id, passengers, acceptPolicies: true });
    expect(submitted.status).toBe(201);
    await bookingsService.confirmPayment(id, `pi_${id}`);
    return id;
  }

  async function change(
    bookingId: string,
    body: Record<string, unknown>,
    user = MONA,
  ) {
    return http()
      .patch(`/api/flight-bookings/${bookingId}/change-flight`)
      .set('Cookie', await as(user))
      .send({ acceptPolicies: true, ...body });
  }

  async function detail(bookingId: string) {
    const response = await http()
      .get(`/api/flight-bookings/${bookingId}`)
      .set('Cookie', await as(MONA))
      .expect(200);
    return response.body as Detail;
  }

  const seats = (f: FlightForBooking, cabin = CabinClass.ECONOMY) =>
    bookingsService.seatsTaken(f.id, cabin);

  // ==========================================================================
  describe('cheaper or same price: applied at once', () => {
    it('moves the booking, refunds the difference and keeps reference and tickets', async () => {
      const old = catalog.add(flight({ flightNumber: 'NP101' }));
      const id = await confirmedBooking([old], [adult({ extraBags: 1 })]);
      const before = await detail(id);
      const cheaper = catalog.add(
        economy(4200, { flightNumber: 'NP103', departsInHours: 31 * DAY }),
      );

      const response = await change(id, { newFlightId: cheaper.id });

      expect(response.status).toBe(200);
      const body = response.body as ChangeResult;
      expect(body).toMatchObject({
        result: 'changed',
        amountDue: 0,
        refundAmount: 800,
        currency: 'EGP',
        expiresAt: null,
      });
      const booking = body.booking;
      expect(booking.status).toBe(FlightBookingStatus.CONFIRMED);
      expect(booking.bookingReference).toBe(before.bookingReference);
      expect(booking.passengers[0].ticketNumber).toBe(
        before.passengers[0].ticketNumber,
      );
      expect(booking.segments[0]).toMatchObject({
        flightId: cheaper.id,
        flightNumber: 'NP103',
      });
      // 4200 fare + 1 extra bag at 800.
      expect(booking.price).toMatchObject({
        fareTotal: 4200,
        baggageTotal: 800,
        totalPrice: 5000,
      });
      expect(booking.pendingChange).toBeNull();
      expect(booking.changes).toEqual([
        expect.objectContaining({
          leg: 'outbound',
          from: expect.objectContaining({
            flightNumber: 'NP101',
            total: 5800,
          }) as unknown,
          to: expect.objectContaining({
            flightNumber: 'NP103',
            total: 5000,
          }) as unknown,
          priceDifference: -800,
          refundAmount: 800,
          refundStatus: 'Refunded',
        }),
      ]);
      expect(refunds.issueRefund).toHaveBeenCalledWith({
        bookingId: id,
        userId: MONA.toString(),
        amount: 800,
        // PAY-03: separate from a later cancellation refund.
        reason: 'change:0',
      });
      expect(notifications.notify).toHaveBeenLastCalledWith(
        MONA.toString(),
        expect.objectContaining({
          type: 'flight_booking_changed',
          message: expect.stringContaining(
            'NP101 was changed to NP103',
          ) as string,
        }),
        expect.objectContaining({
          dedupeKey: expect.stringMatching(
            /^flight_booking_changed:/,
          ) as unknown,
        }),
      );

      // The seat moved with it.
      expect(await seats(old)).toBe(0);
      expect(await seats(cheaper)).toBe(1);

      // The confirmation and PDF use these ticket details.
      const confirmation = await http()
        .get(`/api/flight-bookings/${id}/confirmation`)
        .set('Cookie', await as(MONA))
        .expect(200);
      const { ticket } = confirmation.body as { ticket: FlightTicket };
      expect(ticket.flights[0].flightNumber).toBe('NP103');
      expect(store.rows()[0].flightIds).toEqual([
        new Types.ObjectId(cheaper.id),
      ]);
    });

    it('a change at the same price is applied with no refund', async () => {
      const old = catalog.add(flight());
      const id = await confirmedBooking([old]);
      const same = catalog.add(flight({ flightNumber: 'NP105' }));

      const response = await change(id, { newFlightId: same.id });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        result: 'changed',
        refundAmount: 0,
      });
      expect(refunds.issueRefund).not.toHaveBeenCalled();
      expect((response.body as ChangeResult).booking.changes[0]).toMatchObject({
        priceDifference: 0,
        refundStatus: 'None',
      });
    });

    it('can change cabin on the same flight (dearer here, so it waits)', async () => {
      const f = catalog.add(flight());
      const id = await confirmedBooking([f], [adult({ extraBags: 1 })]);
      // Business is dearer, so it waits for payment: 15000 + 0 - (5000 + 800).
      const response = await change(id, {
        newFlightId: f.id,
        cabinClass: CabinClass.BUSINESS,
      });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        result: 'awaiting_payment',
        amountDue: 9200,
      });
      expect(await seats(f, CabinClass.BUSINESS)).toBe(1);
      expect(await seats(f, CabinClass.ECONOMY)).toBe(1);
    });

    it('changes the return flight of a round trip', async () => {
      const out = catalog.add(flight({ flightNumber: 'NP101' }));
      const back = catalog.add(
        flight({
          flightNumber: 'NP102',
          origin: DXB,
          destination: CAI,
          departsInHours: 37 * DAY,
        }),
      );
      const id = await confirmedBooking([out, back]);
      const laterBack = catalog.add(
        economy(4000, {
          flightNumber: 'NP104',
          origin: DXB,
          destination: CAI,
          departsInHours: 40 * DAY,
        }),
      );

      const response = await change(id, {
        leg: 'return',
        newFlightId: laterBack.id,
      });

      expect(response.status).toBe(200);
      const booking = (response.body as ChangeResult).booking;
      expect(booking.segments.map((s) => s.flightNumber)).toEqual([
        'NP101',
        'NP104',
      ]);
      expect(booking.price.totalPrice).toBe(9000);
      expect(booking.changes[0].leg).toBe('return');
      const stored = store.rows()[0];
      expect(stored.arrivalTime).toEqual(laterBack.arrivalTime);
    });
  });

  // ==========================================================================
  describe('dearer: waits for the fare difference', () => {
    async function pendingChange() {
      const old = catalog.add(flight({ flightNumber: 'NP101' }));
      const id = await confirmedBooking([old]);
      const dearer = catalog.add(
        economy(6500, { flightNumber: 'NP107', departsInHours: 29 * DAY }),
      );
      const response = await change(id, { newFlightId: dearer.id });
      expect(response.status).toBe(200);
      return { id, old, dearer, body: response.body as ChangeResult };
    }

    it('holds the new seats and keeps the old flight until paid', async () => {
      const { id, old, dearer, body } = await pendingChange();

      expect(body).toMatchObject({
        result: 'awaiting_payment',
        amountDue: 1500,
        refundAmount: 0,
        currency: 'EGP',
      });
      expect(new Date(body.expiresAt!).getTime()).toBeGreaterThan(Date.now());
      expect(body.booking.segments[0].flightNumber).toBe('NP101');
      expect(body.booking.pendingChange).toMatchObject({
        leg: 'outbound',
        replaces: 'NP101',
        newFlight: expect.objectContaining({
          flightNumber: 'NP107',
        }) as unknown,
        amountDue: 1500,
      });
      expect(body.booking.nextStep).toMatch(/fare difference/);
      // Both seats are taken while the change is pending.
      expect(await seats(old)).toBe(1);
      expect(await seats(dearer)).toBe(1);
      expect(
        (await bookingsService.seatsTakenByFlight([dearer.id]))[dearer.id],
      ).toEqual({ [CabinClass.ECONOMY]: 1 });

      await expect(
        changeService.getChangePayable(MONA.toString(), id),
      ).resolves.toMatchObject({
        purpose: 'flight_change',
        amount: 1500,
        currency: 'EGP',
      });
      expect(notifications.notify).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ type: 'flight_booking_changed' }),
      );
    });

    it('applies the change when payments confirms, once', async () => {
      const { id, old, dearer } = await pendingChange();

      const applied = await changeService.confirmChangePayment(id, 'pi_chg');
      expect(applied.segments[0].flightNumber).toBe('NP107');
      expect(applied.price.totalPrice).toBe(6500);
      expect(applied.pendingChange).toBeNull();
      expect(applied.changes[0]).toMatchObject({
        priceDifference: 1500,
        refundAmount: 0,
      });
      expect(await seats(old)).toBe(0);
      expect(await seats(dearer)).toBe(1);
      expect(notifications.notify).toHaveBeenLastCalledWith(
        MONA.toString(),
        expect.objectContaining({
          type: 'flight_booking_changed',
          message: expect.stringContaining('You paid 1500 EGP more') as string,
        }),
        expect.objectContaining({
          dedupeKey: expect.stringMatching(
            /^flight_booking_changed:/,
          ) as unknown,
        }),
      );

      // A retried webhook changes nothing.
      const again = await changeService.confirmChangePayment(id, 'pi_chg');
      expect(again.changes).toHaveLength(1);
      expect(store.rows()[0].changes).toHaveLength(1);
    });

    it('an expired change frees its seats and can no longer be paid', async () => {
      const { id, dearer } = await pendingChange();
      store.patch(id, {
        pendingChange: {
          ...(store.rows()[0].pendingChange as object),
          expiresAt: new Date(Date.now() - 1000),
        },
      });

      expect(await seats(dearer)).toBe(0);
      expect((await detail(id)).pendingChange).toBeNull();
      await expect(
        changeService.confirmChangePayment(id, 'pi_late'),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        changeService.getChangePayable(MONA.toString(), id),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('releaseChange frees the held seats at once', async () => {
      const { id, dearer } = await pendingChange();
      await expect(changeService.releaseChange(id)).resolves.toBe(true);
      expect(await seats(dearer)).toBe(0);
      await expect(changeService.releaseChange(id)).resolves.toBe(false);
    });

    it('cannot be paid if the new flight stopped being bookable', async () => {
      const { id, dearer } = await pendingChange();
      catalog.add({ ...dearer, bookable: false, status: 'Cancelled' });
      await expect(
        changeService.confirmChangePayment(id, 'pi_chg'),
      ).rejects.toMatchObject({ status: 409 });
      expect((await detail(id)).segments[0].flightNumber).toBe('NP101');
    });

    it('a newer change replaces the pending one, whose payment is then refused', async () => {
      const { id, dearer } = await pendingChange();
      const cheaper = catalog.add(
        economy(4500, { flightNumber: 'NP109', departsInHours: 32 * DAY }),
      );
      const response = await change(id, { newFlightId: cheaper.id });
      expect(response.body).toMatchObject({ result: 'changed' });
      expect(await seats(dearer)).toBe(0);
      await expect(
        changeService.confirmChangePayment(id, 'pi_old'),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('cancelling the booking frees the seats of a pending change', async () => {
      const { id, dearer } = await pendingChange();
      await http()
        .post(`/api/flight-bookings/${id}/cancel`)
        .set('Cookie', await as(MONA))
        .expect(200);
      expect(await seats(dearer)).toBe(0);
      await expect(
        changeService.confirmChangePayment(id, 'pi_chg'),
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  // ==========================================================================
  describe('seats', () => {
    it('refuses a full cabin with 409 and leaves the booking alone', async () => {
      const old = catalog.add(flight());
      const id = await confirmedBooking([old]);
      const full = catalog.add(economy(4000, { flightNumber: 'NP111' }, 1));
      await confirmedBooking([full], [adult({ firstName: 'Omar' })], OMAR);

      const response = await change(id, { newFlightId: full.id });

      expect(response.status).toBe(409);
      expect((await detail(id)).segments[0].flightId).toBe(old.id);
      expect(refunds.issueRefund).not.toHaveBeenCalled();
    });

    it('counts a pending change of another booking', async () => {
      const target = catalog.add(economy(7000, { flightNumber: 'NP113' }, 1));
      const omars = await confirmedBooking(
        [catalog.add(flight())],
        [adult({ firstName: 'Omar' })],
        OMAR,
      );
      expect(
        (await change(omars, { newFlightId: target.id }, OMAR)).body,
      ).toMatchObject({ result: 'awaiting_payment' });

      const monas = await confirmedBooking([catalog.add(flight())]);
      expect((await change(monas, { newFlightId: target.id })).status).toBe(
        409,
      );
    });

    it('a booking may move within the cabin it already fills', async () => {
      // One seat, held by this booking's own pending change.
      const target = catalog.add(economy(7000, { flightNumber: 'NP115' }, 1));
      const id = await confirmedBooking([catalog.add(flight())]);
      expect((await change(id, { newFlightId: target.id })).status).toBe(200);
      expect((await change(id, { newFlightId: target.id })).status).toBe(200);
    });
  });

  // ==========================================================================
  describe('rules', () => {
    it.each([
      ['different airports', () => flight({ destination: HRG })],
      [
        'another airline',
        () =>
          flight({
            airline: {
              id: new Types.ObjectId().toString(),
              name: 'Desert Wings',
            },
          }),
      ],
      ['another currency', () => flight({ currency: 'USD' })],
    ])('rejects %s with 400', async (_name, make) => {
      const id = await confirmedBooking([catalog.add(flight())]);
      const response = await change(id, {
        newFlightId: catalog.add(make()).id,
      });
      expect(response.status).toBe(400);
    });

    it('rejects the same flight and cabin', async () => {
      const f = catalog.add(flight());
      const id = await confirmedBooking([f]);
      expect((await change(id, { newFlightId: f.id })).status).toBe(400);
    });

    it('rejects a return flight before the outbound lands', async () => {
      const out = catalog.add(flight());
      const back = catalog.add(
        flight({ origin: DXB, destination: CAI, departsInHours: 37 * DAY }),
      );
      const id = await confirmedBooking([out, back]);
      const tooEarly = catalog.add(
        flight({ origin: DXB, destination: CAI, departsInHours: 29 * DAY }),
      );
      const response = await change(id, {
        leg: 'return',
        newFlightId: tooEarly.id,
      });
      expect(response.status).toBe(400);
      expect((response.body as { message: string }).message).toMatch(
        /after the outbound flight lands/,
      );
    });

    it('rejects a return leg on a one-way booking', async () => {
      const id = await confirmedBooking([catalog.add(flight())]);
      const other = catalog.add(flight({ origin: DXB, destination: CAI }));
      expect(
        (await change(id, { leg: 'return', newFlightId: other.id })).status,
      ).toBe(400);
    });

    it('rejects too many extra bags for the new cabin', async () => {
      const f = catalog.add(flight());
      const id = await confirmedBooking([f], [adult({ extraBags: 2 })]);
      // Business allows at most 1 extra bag.
      const response = await change(id, {
        newFlightId: f.id,
        cabinClass: CabinClass.BUSINESS,
      });
      expect(response.status).toBe(400);
      expect((response.body as { message: string }).message).toMatch(
        /at most 1/,
      );
    });

    it('rejects a date on which a child would travel as an adult', async () => {
      const old = catalog.add(flight({ departsInHours: 10 * DAY }));
      const child = {
        type: 'child',
        firstName: 'Laila',
        lastName: 'Hassan',
        // Turns 12 in 20 days.
        dateOfBirth: bornAgo(12, -20),
        nationality: 'EG',
        ...PASSPORT,
      };
      const id = await confirmedBooking([old], [adult(), child], MONA, {
        adults: 1,
        children: 1,
        infants: 0,
      });
      const later = catalog.add(flight({ departsInHours: 30 * DAY }));
      const response = await change(id, { newFlightId: later.id });
      expect(response.status).toBe(400);
      expect((response.body as { message: string }).message).toMatch(
        /travel as adult/,
      );
    });

    it('rejects a trip that ends after a passport expires', async () => {
      const soon = new Date(Date.now() + 40 * DAY * 3600 * 1000)
        .toISOString()
        .slice(0, 10);
      const id = await confirmedBooking(
        [catalog.add(flight())],
        [adult({ passportExpiry: soon })],
      );
      const later = catalog.add(flight({ departsInHours: 45 * DAY }));
      const response = await change(id, { newFlightId: later.id });
      expect(response.status).toBe(400);
      expect((response.body as { message: string }).message).toMatch(
        /passport expires/,
      );
    });

    it('rejects a flight that departs too soon to change', async () => {
      const old = catalog.add(flight());
      const id = await confirmedBooking([old]);
      const row = store.rows()[0];
      store.patch(id, {
        segments: (row.segments as BookedSegment[]).map((s) => ({
          ...s,
          departureTime: new Date(Date.now() + 5 * 60 * 1000),
        })),
      });
      const other = catalog.add(flight({ flightNumber: 'NP117' }));
      const response = await change(id, { newFlightId: other.id });
      expect(response.status).toBe(400);
      expect((response.body as { message: string }).message).toMatch(
        /too soon/,
      );
    });

    it('only changes Confirmed bookings', async () => {
      const f = catalog.add(flight());
      const held = await http()
        .post('/api/flight-bookings/hold')
        .set('Cookie', await as(MONA))
        .send({
          segments: [{ flightId: f.id, cabinClass: CabinClass.ECONOMY }],
          passengers: { adults: 1, children: 0, infants: 0 },
        })
        .expect(201);
      const other = catalog.add(flight({ flightNumber: 'NP119' }));
      expect(
        (
          await change((held.body as { id: string }).id, {
            newFlightId: other.id,
          })
        ).status,
      ).toBe(400);
    });

    it("404s on someone else's booking and on an unknown flight", async () => {
      const id = await confirmedBooking([catalog.add(flight())]);
      const other = catalog.add(flight({ flightNumber: 'NP121' }));
      expect((await change(id, { newFlightId: other.id }, OMAR)).status).toBe(
        404,
      );
      expect(
        (await change(id, { newFlightId: new Types.ObjectId().toString() }))
          .status,
      ).toBe(404);
    });

    it('validates the body', async () => {
      const id = await confirmedBooking([catalog.add(flight())]);
      const other = catalog.add(flight({ flightNumber: 'NP123' }));
      for (const body of [
        { newFlightId: other.id, acceptPolicies: false },
        { newFlightId: 'nope' },
        { newFlightId: other.id, leg: 'sideways' },
        { newFlightId: other.id, cabinClass: 'Cargo' },
        { newFlightId: other.id, extra: 1 },
      ]) {
        expect((await change(id, body)).status).toBe(400);
      }
    });
  });

  // ==========================================================================
  it('keeps the change when the refund call fails (refund stays Pending)', async () => {
    refunds.issueRefund.mockRejectedValueOnce(new Error('stripe down'));
    const id = await confirmedBooking([catalog.add(flight())]);
    const cheaper = catalog.add(economy(4000, { flightNumber: 'NP125' }));
    const response = await change(id, { newFlightId: cheaper.id });
    expect(response.status).toBe(200);
    expect((response.body as ChangeResult).booking.changes[0]).toMatchObject({
      refundAmount: 1000,
      refundStatus: 'Pending',
    });
  });
});
