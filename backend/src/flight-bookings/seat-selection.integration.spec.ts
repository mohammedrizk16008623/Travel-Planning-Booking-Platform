import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { AuthService } from '../auth/auth.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { NotificationsService } from '../notifications/notifications.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import type { detailView } from './flight-booking.view';
import {
  CabinClass,
  FLIGHT_REFUND_PORT,
  FlightBookingStatus,
} from './flight-bookings.constants';
import { FlightBookingsController } from './flight-bookings.controller';
import { FlightBookingsService } from './flight-bookings.service';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import type { FlightForBooking } from './flight-catalog.port';
import { FlightChangeService } from './flight-change.service';
import { FlightNotifier } from './flight-notifier';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import { cabinLayout } from './seat-map';
import { SeatSelectionService } from './seat-selection.service';
import { FlightBooking } from './schemas/flight-booking.schema';
import { fakeCatalog, flight, HRG, CAI } from './testing/flight-fixtures';
import { memoryConnection, memoryModel } from './testing/memory-model';
import { sessionUsers } from './testing/session-users';

type Detail = ReturnType<typeof detailView>;
interface SeatMap {
  leg: string;
  flightNumber: string;
  cabinClass: string;
  canSelect: boolean;
  reason: string | null;
  seatLetters: string;
  seatsFree: number;
  rows: {
    row: number;
    seats: { seat: string; status: string; passengerIndex: number | null }[];
  }[];
  passengers: { passengerIndex: number; name: string; seat: string | null }[];
}
interface SelectResult {
  leg: string;
  flightNumber: string;
  seats: { passengerIndex: number; name: string; seat: string }[];
  booking: Detail;
}

/**
 * FLT-28 over HTTP: real guards, ValidationPipe, controller and services,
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

function bornAgo(years: number, days = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const PASSPORT = { passportNumber: 'A1234567', passportExpiry: '2035-01-01' };
const person = (firstName: string, extra: Record<string, unknown> = {}) => ({
  type: 'adult',
  firstName,
  lastName: 'Hassan',
  dateOfBirth: '1995-03-14',
  nationality: 'EG',
  ...PASSPORT,
  ...extra,
});
const infant = () =>
  person('Yara', { type: 'infant', dateOfBirth: bornAgo(0, 200) });

/** A domestic flight (no passports needed) with 8 economy seats. */
const domestic = (overrides: Partial<FlightForBooking> = {}) => {
  const base = flight({ origin: CAI, destination: HRG, ...overrides });
  return {
    ...base,
    cabins: base.cabins.map((c) =>
      c.cabinClass === CabinClass.ECONOMY ? { ...c, capacity: 8 } : c,
    ),
  };
};

describe('Seat map layout (FLT-28)', () => {
  it('numbers rows from 1 and fills the last row partly', () => {
    const economy = cabinLayout(CabinClass.ECONOMY, 8);
    expect(economy.letters.join('')).toBe('ABCDEF');
    expect(economy.rows).toEqual([
      { row: 1, seats: ['1A', '1B', '1C', '1D', '1E', '1F'] },
      { row: 2, seats: ['2A', '2B'] },
    ]);
    const business = cabinLayout(CabinClass.BUSINESS, 6);
    expect(business.rows.map((r) => r.seats.join(' '))).toEqual([
      '1A 1C 1D 1F',
      '2A 2C',
    ]);
  });
});

describe('Pick seats over HTTP (FLT-28)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let bookingsService: FlightBookingsService;
  let myBookings: MyFlightBookingsService;
  const store = memoryModel({
    passengers: [],
    detailsSubmittedAt: null,
    policiesAcceptedAt: null,
    refundStatus: 'None',
    baggageTotal: 0,
    pendingChange: null,
    changes: [],
  });
  const catalog = fakeCatalog();
  const refunds = {
    issueRefund: jest.fn(() =>
      Promise.resolve({ status: 'Refunded' as const, refundId: 're_seat' }),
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
        {
          provide: NotificationsService,
          useValue: { notify: jest.fn(() => Promise.resolve()) },
        },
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
    myBookings = moduleRef.get(MyFlightBookingsService);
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

  /** Holds and submits a booking; pays it unless `pay` is false. */
  async function booking(
    flights: FlightForBooking[],
    passengers: Record<string, unknown>[] = [person('Mona')],
    { user = MONA, pay = true } = {},
  ) {
    const counts = {
      adults: passengers.filter((p) => p.type === 'adult').length,
      children: passengers.filter((p) => p.type === 'child').length,
      infants: passengers.filter((p) => p.type === 'infant').length,
    };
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
    if (pay) await bookingsService.confirmPayment(id, `pi_${id}`);
    return id;
  }

  async function pick(
    id: string,
    body: Record<string, unknown>,
    user = MONA,
  ): Promise<request.Response> {
    return http()
      .patch(`/api/flight-bookings/${id}/seat`)
      .set('Cookie', await as(user))
      .send(body);
  }

  async function seatMap(id: string, leg?: string, user = MONA) {
    return http()
      .get(`/api/flight-bookings/${id}/seats${leg ? `?leg=${leg}` : ''}`)
      .set('Cookie', await as(user));
  }

  const statusOf = (map: SeatMap, seat: string) =>
    map.rows.flatMap((r) => r.seats).find((s) => s.seat === seat)!;

  it('shows the seat map, picks seats and shows them on the booking and e-ticket', async () => {
    const f = catalog.add(domestic({ flightNumber: 'NP301' }));
    const id = await booking([f], [person('Mona'), person('Omar')]);

    const before = (await seatMap(id)).body as SeatMap;
    expect(before).toMatchObject({
      leg: 'outbound',
      flightNumber: 'NP301',
      cabinClass: CabinClass.ECONOMY,
      canSelect: true,
      reason: null,
      seatLetters: 'ABCDEF',
      seatsFree: 8,
    });
    expect(before.rows.map((r) => r.seats.length)).toEqual([6, 2]);
    expect(before.passengers.map((p) => p.seat)).toEqual([null, null]);

    const response = await pick(id, {
      seats: [
        { passengerIndex: 0, seat: '1a' },
        { passengerIndex: 1, seat: '1B' },
      ],
    });
    expect(response.status).toBe(200);
    const body = response.body as SelectResult;
    expect(body.seats).toEqual([
      { passengerIndex: 0, name: 'Mona Hassan', seat: '1A' },
      { passengerIndex: 1, name: 'Omar Hassan', seat: '1B' },
    ]);
    expect(body.booking.segments[0].seats).toEqual([
      { passengerIndex: 0, seat: '1A' },
      { passengerIndex: 1, seat: '1B' },
    ]);

    const after = (await seatMap(id)).body as SeatMap;
    expect(statusOf(after, '1A')).toEqual({
      seat: '1A',
      status: 'mine',
      passengerIndex: 0,
    });
    expect(after.seatsFree).toBe(6);

    const ticket = await myBookings.eTicket(MONA.toString(), id);
    expect(ticket.flights[0].seats).toHaveLength(2);
  });

  it('lets one passenger move and keeps the other seat', async () => {
    const f = catalog.add(domestic());
    const id = await booking([f], [person('Mona'), person('Omar')]);
    await pick(id, {
      seats: [
        { passengerIndex: 0, seat: '1A' },
        { passengerIndex: 1, seat: '1B' },
      ],
    }).then((r) => expect(r.status).toBe(200));

    const moved = await pick(id, {
      seats: [{ passengerIndex: 1, seat: '2B' }],
    });
    expect(moved.status).toBe(200);
    expect((moved.body as SelectResult).seats.map((s) => s.seat)).toEqual([
      '1A',
      '2B',
    ]);

    // Taking a seat a fellow passenger keeps is refused; a swap works.
    const blocked = await pick(id, {
      seats: [{ passengerIndex: 1, seat: '1A' }],
    });
    expect(blocked.status).toBe(400);
    const swapped = await pick(id, {
      seats: [
        { passengerIndex: 0, seat: '2B' },
        { passengerIndex: 1, seat: '1A' },
      ],
    });
    expect(swapped.status).toBe(200);
    expect((swapped.body as SelectResult).seats.map((s) => s.seat)).toEqual([
      '2B',
      '1A',
    ]);
  });

  it('refuses a seat another booking has, and frees it when that booking is cancelled', async () => {
    const f = catalog.add(domestic());
    const mona = await booking([f]);
    const omar = await booking([f], [person('Omar')], { user: OMAR });
    await pick(mona, { seats: [{ passengerIndex: 0, seat: '1C' }] }).then((r) =>
      expect(r.status).toBe(200),
    );

    const map = (await seatMap(omar, undefined, OMAR)).body as SeatMap;
    expect(statusOf(map, '1C')).toEqual({
      seat: '1C',
      status: 'taken',
      passengerIndex: null,
    });
    const taken = await pick(
      omar,
      { seats: [{ passengerIndex: 0, seat: '1C' }] },
      OMAR,
    );
    expect(taken.status).toBe(409);
    expect((taken.body as { message: string }).message).toContain(
      'already taken',
    );

    await http()
      .post(`/api/flight-bookings/${mona}/cancel`)
      .set('Cookie', await as(MONA))
      .expect(200);
    const freed = await pick(
      omar,
      { seats: [{ passengerIndex: 0, seat: '1C' }] },
      OMAR,
    );
    expect(freed.status).toBe(200);
  });

  it('frees a seat when the other hold expires', async () => {
    const f = catalog.add(domestic());
    const held = await booking([f], [person('Mona')], { pay: false });
    const omar = await booking([f], [person('Omar')], { user: OMAR });
    await pick(held, { seats: [{ passengerIndex: 0, seat: '2A' }] }).then((r) =>
      expect(r.status).toBe(200),
    );
    await pick(omar, { seats: [{ passengerIndex: 0, seat: '2A' }] }, OMAR).then(
      (r) => expect(r.status).toBe(409),
    );

    store.patch(held, { holdExpiresAt: new Date(Date.now() - 1000) });
    await pick(omar, { seats: [{ passengerIndex: 0, seat: '2A' }] }, OMAR).then(
      (r) => expect(r.status).toBe(200),
    );
    // The expired booking itself can no longer pick.
    await pick(held, { seats: [{ passengerIndex: 0, seat: '2B' }] }).then((r) =>
      expect(r.status).toBe(409),
    );
  });

  it('works on a held booking with details, and new details clear the seats', async () => {
    const f = catalog.add(domestic());
    const id = await booking([f], [person('Mona')], { pay: false });
    await pick(id, { seats: [{ passengerIndex: 0, seat: '1F' }] }).then((r) =>
      expect(r.status).toBe(200),
    );

    const resubmitted = await http()
      .post('/api/flight-bookings')
      .set('Cookie', await as(MONA))
      .send({
        bookingId: id,
        passengers: [person('Mona', { lastName: 'Saleh' })],
        acceptPolicies: true,
      });
    expect(resubmitted.status).toBe(201);
    expect((resubmitted.body as Detail).segments[0].seats).toEqual([]);

    // Seats stay through payment.
    await pick(id, { seats: [{ passengerIndex: 0, seat: '1F' }] });
    await bookingsService.confirmPayment(id, `pi_${id}`);
    const detail = await http()
      .get(`/api/flight-bookings/${id}`)
      .set('Cookie', await as(MONA))
      .expect(200);
    expect((detail.body as Detail).segments[0].seats).toEqual([
      { passengerIndex: 0, seat: '1F' },
    ]);
  });

  it('needs the passenger details first', async () => {
    const f = catalog.add(domestic());
    const held = await http()
      .post('/api/flight-bookings/hold')
      .set('Cookie', await as(MONA))
      .send({
        segments: [{ flightId: f.id, cabinClass: CabinClass.ECONOMY }],
        passengers: { adults: 1, children: 0, infants: 0 },
      });
    const id = (held.body as { id: string }).id;
    const map = (await seatMap(id)).body as SeatMap;
    expect(map.canSelect).toBe(false);
    expect(map.reason).toContain('passenger details');
    await pick(id, { seats: [{ passengerIndex: 0, seat: '1A' }] }).then((r) =>
      expect(r.status).toBe(400),
    );
  });

  it('picks seats on the return flight of a round trip separately', async () => {
    const out = catalog.add(domestic({ flightNumber: 'NP301' }));
    const back = catalog.add(
      domestic({
        flightNumber: 'NP302',
        origin: HRG,
        destination: CAI,
        departureTime: new Date(Date.now() + 40 * 24 * 3600 * 1000),
        arrivalTime: new Date(Date.now() + 40 * 24 * 3600 * 1000 + 3600_000),
      }),
    );
    const id = await booking([out, back]);

    const response = await pick(id, {
      leg: 'return',
      seats: [{ passengerIndex: 0, seat: '2A' }],
    });
    expect(response.status).toBe(200);
    expect((response.body as SelectResult).flightNumber).toBe('NP302');
    const segments = (response.body as SelectResult).booking.segments;
    expect(segments[0].seats).toEqual([]);
    expect(segments[1].seats).toEqual([{ passengerIndex: 0, seat: '2A' }]);

    const map = (await seatMap(id, 'return')).body as SeatMap;
    expect(map.flightNumber).toBe('NP302');
  });

  it('rejects bad requests', async () => {
    const f = catalog.add(domestic());
    const id = await booking([f], [person('Mona'), infant()]);
    const cases: [Record<string, unknown>, number, string?][] = [
      [{ seats: [] }, 400],
      [{ seats: [{ passengerIndex: 0, seat: 'A1' }] }, 400],
      [{ seats: [{ passengerIndex: 0, seat: '9A' }] }, 400, 'does not exist'],
      [{ seats: [{ passengerIndex: 0, seat: '2C' }] }, 400, 'does not exist'],
      [{ seats: [{ passengerIndex: 1, seat: '1A' }] }, 400, 'infant'],
      [{ seats: [{ passengerIndex: 2, seat: '1A' }] }, 400, 'no passenger'],
      [
        {
          seats: [
            { passengerIndex: 0, seat: '1A' },
            { passengerIndex: 0, seat: '1B' },
          ],
        },
        400,
        'twice',
      ],
      [{ leg: 'return', seats: [{ passengerIndex: 0, seat: '1A' }] }, 400],
      [{ seats: [{ passengerIndex: 0, seat: '1A' }], price: 0 }, 400],
    ];
    for (const [body, status, text] of cases) {
      const response = await pick(id, body);
      expect([JSON.stringify(body), response.status]).toEqual([
        JSON.stringify(body),
        status,
      ]);
      if (text) {
        expect(JSON.stringify(response.body)).toContain(text);
      }
    }
  });

  it("hides other travellers' bookings and refuses cancelled or departed flights", async () => {
    const f = catalog.add(domestic());
    const id = await booking([f]);
    await pick(id, { seats: [{ passengerIndex: 0, seat: '1A' }] }, OMAR).then(
      (r) => expect(r.status).toBe(404),
    );
    await seatMap(id, undefined, OMAR).then((r) => expect(r.status).toBe(404));
    await http()
      .patch(`/api/flight-bookings/${id}/seat`)
      .send({ seats: [{ passengerIndex: 0, seat: '1A' }] })
      .expect(401);

    const row = store.rows().find((r) => r._id.toString() === id)!;
    const segments = row.segments as Record<string, unknown>[];
    store.patch(id, {
      segments: segments.map((s) => ({
        ...s,
        departureTime: new Date(Date.now() - 1000),
      })),
    });
    await pick(id, { seats: [{ passengerIndex: 0, seat: '1A' }] }).then((r) =>
      expect(r.status).toBe(400),
    );

    store.patch(id, { status: FlightBookingStatus.CANCELLED });
    await pick(id, { seats: [{ passengerIndex: 0, seat: '1A' }] }).then((r) =>
      expect(r.status).toBe(409),
    );
  });
});
