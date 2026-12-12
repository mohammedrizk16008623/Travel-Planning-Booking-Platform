import { ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { mongo, Mongoose, Types } from 'mongoose';
import type { HydratedDocument } from 'mongoose';
import type { PipelineStage } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthService } from '../auth/auth.service';
import { ITINERARY_AIRPORT_MODEL } from '../itineraries/schemas/reference-data.schema';
import { Notification } from '../notifications/schemas/notification.schema';
import { UserRole } from '../users/schemas/user.schema';
import { FLIGHT_SCHEDULE_BOOKING_READER } from './flight-schedule-bookings.port';
import type {
  FlightSearchBounds,
  FlightSearchPage,
} from './flight-search.pipeline';
import { FlightsController } from './flights.controller';
import { FlightsService } from './flights.service';
import type { CabinInventory } from './schemas/cabin-inventory.schema';
import { Flight, FlightSchema, FlightStatus } from './schemas/flight.schema';
import { NotificationEmailService } from '../notifications/notification-email.service';

describe('POST /api/flights', () => {
  let app: INestApplication<App>;
  const FlightModel = new Mongoose().model(Flight.name, FlightSchema);
  const stored = new Map<string, HydratedDocument<Flight>>();
  const findFlight = (id: string) =>
    [...stored.values()].find((flight) => flight._id.equals(id));
  const lookupFlight = (id: string) => ({
    lean: () => ({ exec: () => Promise.resolve(findFlight(id) ?? null) }),
  });
  const beforeCabinUpdate = jest.fn();
  const beforeScheduleUpdate = jest.fn();
  const sendNotificationEmail = jest.fn(() => Promise.resolve());
  const transactionSession = { flightScheduleTest: true };
  const releaseExpiredHolds = jest.fn<Promise<void>, []>();
  const confirmedUserIds = jest.fn<
    Promise<Types.ObjectId[]>,
    [Types.ObjectId, object]
  >();
  const insertNotifications = jest.fn<
    Promise<void>,
    [Partial<Notification>[], object]
  >();
  const searchResults = jest.fn<
    Promise<(FlightSearchPage | FlightSearchBounds)[]>,
    []
  >();

  type ScheduleFilter = {
    _id: Types.ObjectId;
    airlineId: Types.ObjectId;
    status: FlightStatus;
    departureAirport: string;
    arrivalAirport: string;
    departureTimeUtc: { $eq: Date; $gt: Date };
    arrivalTimeUtc: Date;
    hasBookings?: { $ne: true };
  };

  type CounterFilter = number | { $in: (number | null)[] };
  function matchesCounter(
    filter: CounterFilter | undefined,
    value: number | null | undefined,
  ) {
    if (filter === undefined) return true;
    return typeof filter === 'number'
      ? filter === value
      : filter.$in.includes(value ?? null);
  }
  const moderator = new Types.ObjectId();
  const otherModerator = new Types.ObjectId();
  const unassignedModerator = new Types.ObjectId();
  const conflictingModerator = new Types.ObjectId();
  const airline = new Types.ObjectId();
  const otherAirline = new Types.ObjectId();
  interface AirlineFixture {
    _id: Types.ObjectId;
    name: string;
    code: string;
    logoUrl: string | null;
    isActive: boolean;
    moderatorId: Types.ObjectId;
    cancellationPolicy?: {
      tiers: {
        daysBeforeDeparture: number;
        refundPercentage: number;
        internalNote?: string;
      }[];
    };
  }
  const airlineRecords = new Map<string, AirlineFixture>();
  const assignments = new Map([
    [moderator.toString(), [airline]],
    [otherModerator.toString(), [otherAirline]],
    [conflictingModerator.toString(), [airline, otherAirline]],
  ]);
  const airportRecords = [
    {
      iata_code: 'CAI',
      name: 'Cairo International Airport',
      city_id: 'cairo',
      country_code: 'EG',
      time_zone: 'Africa/Cairo',
    },
    {
      iata_code: 'LHR',
      name: 'Heathrow Airport',
      city_id: 'london',
      country_code: 'GB',
      time_zone: 'Europe/London',
    },
    {
      iata_code: 'JFK',
      name: 'John F. Kennedy International Airport',
      city_id: 'new_york',
      country_code: 'US',
      time_zone: 'America/New_York',
    },
  ];
  function flightKey(flight: Flight) {
    return [
      flight.airlineId.toString(),
      flight.flightNumber,
      flight.departureLocalDate,
    ].join('/');
  }
  type MineFilter = {
    airlineId: Types.ObjectId;
    departureTimeUtc: { $gt?: Date; $lte?: Date };
  };
  const mineRows = (filter: MineFilter) =>
    [...stored.values()]
      .map((flight) => flight.toObject() as Flight & { _id: Types.ObjectId })
      .filter(
        (flight) =>
          flight.airlineId.equals(filter.airlineId) &&
          (!filter.departureTimeUtc.$gt ||
            flight.departureTimeUtc > filter.departureTimeUtc.$gt) &&
          (!filter.departureTimeUtc.$lte ||
            flight.departureTimeUtc <= filter.departureTimeUtc.$lte),
      );
  const flightModel = {
    init: jest.fn(),
    find: (filter: MineFilter) => ({
      sort: ({ departureTimeUtc }: { departureTimeUtc: 1 | -1 }) => ({
        skip: (skip: number) => ({
          limit: (limit: number) => ({
            lean: () => ({
              exec: () =>
                Promise.resolve(
                  mineRows(filter)
                    .sort(
                      (a, b) =>
                        departureTimeUtc *
                        (a.departureTimeUtc.getTime() -
                          b.departureTimeUtc.getTime()),
                    )
                    .slice(skip, skip + limit),
                ),
            }),
          }),
        }),
      }),
    }),
    countDocuments: (filter: MineFilter) => ({
      exec: () => Promise.resolve(mineRows(filter).length),
    }),
    aggregate: jest.fn<{ exec: typeof searchResults }, [PipelineStage[]]>(
      () => ({ exec: searchResults }),
    ),
    findById: (id: string) => ({
      ...lookupFlight(id),
      select: () => lookupFlight(id),
    }),
    findOneAndUpdate: (
      filter:
        | ScheduleFilter
        | {
            _id: string;
            airlineId: Types.ObjectId;
            status: FlightStatus;
            departureTimeUtc: { $gt: Date };
            cabins: {
              $elemMatch: {
                _id: Types.ObjectId;
                bookedSeats?: CounterFilter;
                heldSeats?: CounterFilter;
              };
            };
          },
      update: { $set: Partial<Flight> | Record<string, number | undefined> },
    ) => ({
      lean: () => ({
        exec: () => {
          if ('departureAirport' in filter) {
            beforeScheduleUpdate();
            const flight = findFlight(filter._id.toString());
            if (
              !flight ||
              !flight.airlineId.equals(filter.airlineId) ||
              flight.status !== filter.status ||
              flight.departureAirport !== filter.departureAirport ||
              flight.arrivalAirport !== filter.arrivalAirport ||
              flight.departureTimeUtc.getTime() !==
                filter.departureTimeUtc.$eq.getTime() ||
              flight.departureTimeUtc <= filter.departureTimeUtc.$gt ||
              flight.arrivalTimeUtc.getTime() !==
                filter.arrivalTimeUtc.getTime() ||
              (filter.hasBookings !== undefined &&
                (flight.hasBookings ||
                  flight.cabins.some(
                    (cabin) =>
                      (cabin.bookedSeats ?? 0) > 0 ||
                      (cabin.heldSeats ?? 0) > 0,
                  )))
            ) {
              return Promise.resolve(null);
            }
            const saved = new FlightModel({
              ...flight.toObject(),
              ...update.$set,
            });
            const key = flightKey(saved);
            if (key !== flightKey(flight) && stored.has(key)) {
              return Promise.reject(
                new mongo.MongoServerError({
                  code: 11000,
                  errmsg: 'Duplicate',
                }),
              );
            }
            stored.delete(flightKey(flight));
            stored.set(key, saved);
            return Promise.resolve(saved);
          }
          beforeCabinUpdate();
          const flight = findFlight(filter._id);
          if (
            !flight ||
            !flight.airlineId.equals(filter.airlineId) ||
            flight.status !== filter.status ||
            flight.departureTimeUtc <= filter.departureTimeUtc.$gt
          ) {
            return Promise.resolve(null);
          }
          const match = filter.cabins.$elemMatch;
          const cabin = flight.cabins.find(({ _id }) => _id.equals(match._id));
          if (
            !cabin ||
            !matchesCounter(match.bookedSeats, cabin.bookedSeats) ||
            !matchesCounter(match.heldSeats, cabin.heldSeats)
          ) {
            return Promise.resolve(null);
          }
          const changes = update.$set as Record<string, number | undefined>;
          const price = changes['cabins.$.price'];
          const totalSeats = changes['cabins.$.totalSeats'];
          if (price !== undefined) cabin.price = price;
          if (totalSeats !== undefined) cabin.totalSeats = totalSeats;
          return Promise.resolve(flight);
        },
      }),
    }),
    updateOne: (
      filter: {
        _id: string;
        airlineId: Types.ObjectId;
        status: FlightStatus;
        departureTimeUtc: { $gt: Date };
        'cabins.cabinClass': { $ne: CabinInventory['cabinClass'] };
      },
      update: { $push: { cabins: CabinInventory } },
    ) => ({
      exec: () => {
        const flight = findFlight(filter._id);
        if (
          !flight ||
          !flight.airlineId.equals(filter.airlineId) ||
          flight.status !== filter.status ||
          flight.departureTimeUtc <= filter.departureTimeUtc.$gt ||
          flight.cabins.some(
            (cabin) => cabin.cabinClass === filter['cabins.cabinClass'].$ne,
          )
        ) {
          return Promise.resolve({ matchedCount: 0 });
        }
        flight.cabins.push(update.$push.cabins);
        return Promise.resolve({ matchedCount: 1 });
      },
    }),
    create: async (input: Partial<Flight>) => {
      const flight = new FlightModel(input);
      await flight.validate();
      const key = flightKey(flight);
      if (stored.has(key)) {
        throw new mongo.MongoServerError({ code: 11000, errmsg: 'Duplicate' });
      }
      stored.set(key, flight);
      return flight;
    },
  };
  const airports = {
    find: ({ iata_code }: { iata_code: { $in: string[] } }) => ({
      select: () => ({
        lean: () => ({
          exec: () =>
            Promise.resolve(
              airportRecords.filter((record) =>
                iata_code.$in.includes(record.iata_code),
              ),
            ),
        }),
      }),
    }),
  };
  const connection = {
    transaction: async (work: (session: object) => Promise<unknown>) => {
      const snapshot = new Map(stored);
      try {
        return await work(transactionSession);
      } catch (error) {
        stored.clear();
        for (const [key, flight] of snapshot) stored.set(key, flight);
        throw error;
      }
    },
    collection: jest.fn((name: string) => {
      if (name !== 'airlines')
        throw new Error(`Unexpected collection: ${name}`);
      return {
        findOne: ({ _id }: { _id: Types.ObjectId }) =>
          Promise.resolve(airlineRecords.get(_id.toString()) ?? null),
        find: ({ moderatorId }: { moderatorId: Types.ObjectId }) => ({
          limit: (limit: number) => ({
            toArray: () =>
              Promise.resolve(
                (assignments.get(moderatorId.toString()) ?? [])
                  .slice(0, limit)
                  .map((_id) => ({ _id })),
              ),
          }),
        }),
      };
    }),
  };

  const input = {
    flightNumber: 'MS777',
    departureAirport: 'CAI',
    arrivalAirport: 'LHR',
    departureLocalDateTime: '2027-06-15T10:00',
    arrivalLocalDateTime: '2027-06-15T13:30',
  };
  const http = () => request(app.getHttpServer());
  const create = (actor = moderator.toString()) =>
    http().post('/api/flights').set('Cookie', `access_token=${actor}`);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [FlightsController],
      providers: [
        FlightsService,
        { provide: getConnectionToken(), useValue: connection },
        { provide: getModelToken(Flight.name), useValue: flightModel },
        { provide: getModelToken(ITINERARY_AIRPORT_MODEL), useValue: airports },
        {
          provide: getModelToken(Notification.name),
          useValue: { insertMany: insertNotifications },
        },
        {
          provide: NotificationEmailService,
          useValue: { sendNotification: sendNotificationEmail },
        },
        {
          provide: FLIGHT_SCHEDULE_BOOKING_READER,
          useValue: { confirmedUserIds, releaseExpiredHolds },
        },
        {
          provide: AuthService,
          useValue: {
            verifyAccessToken: (token: string) => ({
              userId: token,
              sessionId: 'test-session',
            }),
            getAuthenticatedUser: (userId: string) => ({
              role:
                userId === String(UserRole.ADMIN)
                  ? UserRole.ADMIN
                  : UserRole.AIRLINE_MODERATOR,
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  beforeEach(() => {
    stored.clear();
    airlineRecords.clear();
    airlineRecords.set(airline.toString(), {
      _id: airline,
      name: 'EgyptAir',
      code: 'MS',
      logoUrl: '/api/airlines/logos/example.png',
      isActive: true,
      moderatorId: moderator,
    });
    flightModel.aggregate.mockClear();
    searchResults.mockReset();
    confirmedUserIds.mockReset().mockResolvedValue([]);
    releaseExpiredHolds.mockReset().mockResolvedValue(undefined);
    insertNotifications.mockReset().mockResolvedValue(undefined);
    sendNotificationEmail.mockClear();
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T00:00:00Z'));
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await app?.close();
  });

  it('uses the moderator assignment and stores each airport local time in UTC', async () => {
    const response = await create()
      .send({
        ...input,
        flightNumber: ' ms777 ',
        departureAirport: ' cai ',
        arrivalLocalDateTime: '2027-06-15T13:30:25',
      })
      .expect(201);
    const { id, ...profile } = response.body as { id: string };
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expect(profile).toEqual({
      airlineId: airline.toString(),
      flightNumber: 'MS777',
      departureAirport: 'CAI',
      arrivalAirport: 'LHR',
      departureTimeUtc: '2027-06-15T07:00:00.000Z',
      arrivalTimeUtc: '2027-06-15T12:30:25.000Z',
      departureLocalDate: '2027-06-15',
      status: 'Scheduled',
    });
    expect([...stored.values()][0].departureTimeUtc).toEqual(
      new Date('2027-06-15T07:00:00Z'),
    );
  });

  it('requires an authenticated moderator assigned to exactly one airline', async () => {
    await http().post('/api/flights').send(input).expect(401);
    await create(UserRole.ADMIN).send(input).expect(403);
    await create(unassignedModerator.toString()).send(input).expect(403);
    await create(conflictingModerator.toString()).send(input).expect(403);
    await create()
      .send({ ...input, airlineId: otherAirline.toString() })
      .expect(400);
    expect(stored.size).toBe(0);
  });

  it.each([
    ['identical airports', { arrivalAirport: 'cai' }],
    ['unknown departure airport', { departureAirport: 'AAA' }],
    ['unknown arrival airport', { arrivalAirport: 'AAA' }],
    ['blank flight number', { flightNumber: ' ' }],
    ['invalid date', { departureLocalDateTime: '2027-02-30T10:00' }],
    ['invalid time', { arrivalLocalDateTime: '2027-06-15T24:00' }],
    ['a past departure', { departureLocalDateTime: '2026-11-19T23:30' }],
  ])('rejects %s', async (_label, fields) => {
    await create()
      .send({ ...input, ...fields })
      .expect(400);
    expect(stored.size).toBe(0);
  });

  it('compares arrival and departure using UTC', async () => {
    await create()
      .send({ ...input, arrivalLocalDateTime: '2027-06-15T09:00' })
      .expect(201);
    await create()
      .send({
        ...input,
        departureAirport: 'LHR',
        arrivalAirport: 'CAI',
        arrivalLocalDateTime: '2027-06-15T11:45',
      })
      .expect(400);
    await create()
      .send({ ...input, arrivalLocalDateTime: '2027-06-15T08:00' })
      .expect(400);
  });

  it('rejects skipped and ambiguous local times without a valid offset', async () => {
    const londonDeparture = {
      ...input,
      departureAirport: 'LHR',
      arrivalAirport: 'CAI',
      arrivalLocalDateTime: '2027-10-31T09:00',
    };
    await create()
      .send({ ...londonDeparture, departureLocalDateTime: '2027-03-28T01:30' })
      .expect(400);
    await create()
      .send({ ...londonDeparture, departureLocalDateTime: '2027-10-31T01:30' })
      .expect(400);
    await create()
      .send({
        ...londonDeparture,
        departureLocalDateTime: '2027-10-31T01:30+02:00',
      })
      .expect(400);
    expect(stored.size).toBe(0);
  });

  it.each([
    ['+01:00', '2027-10-31T00:30:00.000Z'],
    ['+00:00', '2027-10-31T01:30:00.000Z'],
  ])(
    'uses %s to resolve the repeated London hour',
    async (offset, expected) => {
      const response = await create()
        .send({
          ...input,
          departureAirport: 'LHR',
          arrivalAirport: 'CAI',
          departureLocalDateTime: `2027-10-31T01:30${offset}`,
          arrivalLocalDateTime: '2027-10-31T09:00',
        })
        .expect(201);
      expect(response.body).toMatchObject({ departureTimeUtc: expected });
    },
  );

  it('enforces uniqueness per airline and local departure date', async () => {
    expect(flightModel.init).toHaveBeenCalledTimes(1);
    expect(
      FlightSchema.indexes().some(
        ([keys, options]) =>
          keys.airlineId === 1 &&
          keys.flightNumber === 1 &&
          keys.departureLocalDate === 1 &&
          options.unique === true,
      ),
    ).toBe(true);
    const first = {
      ...input,
      departureLocalDateTime: '2027-11-22T00:40',
      arrivalLocalDateTime: '2027-11-22T04:00',
    };
    const second = {
      ...first,
      departureLocalDateTime: '2027-11-22T11:00',
      arrivalLocalDateTime: '2027-11-22T14:00',
    };
    const firstResponse = await create().send(first).expect(201);
    expect(firstResponse.body).toMatchObject({
      departureTimeUtc: '2027-11-21T22:40:00.000Z',
      departureLocalDate: '2027-11-22',
    });
    await create()
      .send({ ...second, flightNumber: ' ms777 ' })
      .expect(409);
    await create(otherModerator.toString()).send(second).expect(201);
    await create()
      .send({
        ...second,
        departureLocalDateTime: '2027-11-23T11:00',
        arrivalLocalDateTime: '2027-11-23T14:00',
      })
      .expect(201);
  });

  it('returns one success and one conflict for competing submissions', async () => {
    const responses = await Promise.all([
      create().send(input),
      create().send(input),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect(stored.size).toBe(1);
  });

  describe('GET /api/flights/mine (FLT-06, FLT-29)', () => {
    const mine = (query = '', actor = moderator.toString()) =>
      http()
        .get(`/api/flights/mine${query}`)
        .set('Cookie', `access_token=${actor}`);

    // Other tests share the store: set it aside and put it back afterwards.
    let saved: [string, HydratedDocument<Flight>][] = [];
    beforeAll(() => {
      saved = [...stored.entries()];
    });
    beforeEach(() => stored.clear());
    afterAll(() => {
      stored.clear();
      for (const [key, flight] of saved) stored.set(key, flight);
    });

    it('lists only the airline flights in the chosen window with seats left', async () => {
      const soon = await flightModel.create({
        airlineId: airline,
        flightNumber: 'MS100',
        departureAirport: 'CAI',
        arrivalAirport: 'LHR',
        departureTimeUtc: new Date('2099-01-02T08:00:00Z'),
        arrivalTimeUtc: new Date('2099-01-02T13:00:00Z'),
        departureLocalDate: '2099-01-02',
        cabins: [
          {
            _id: new Types.ObjectId(),
            cabinClass: 'Economy',
            totalSeats: 10,
            price: 100,
            freeBaggageAllowance: 1,
            maxWeightPerBagKg: 23,
            bookedSeats: 3,
            heldSeats: 2,
          },
        ],
      });
      await flightModel.create({
        airlineId: airline,
        flightNumber: 'MS101',
        departureAirport: 'CAI',
        arrivalAirport: 'LHR',
        departureTimeUtc: new Date('2099-03-02T08:00:00Z'),
        arrivalTimeUtc: new Date('2099-03-02T13:00:00Z'),
        departureLocalDate: '2099-03-02',
      });
      await flightModel.create({
        airlineId: airline,
        flightNumber: 'MS050',
        departureAirport: 'CAI',
        arrivalAirport: 'LHR',
        departureTimeUtc: new Date('2020-03-02T08:00:00Z'),
        arrivalTimeUtc: new Date('2020-03-02T13:00:00Z'),
        departureLocalDate: '2020-03-02',
      });
      await flightModel.create({
        airlineId: otherAirline,
        flightNumber: 'XX100',
        departureAirport: 'CAI',
        arrivalAirport: 'LHR',
        departureTimeUtc: new Date('2099-01-01T08:00:00Z'),
        arrivalTimeUtc: new Date('2099-01-01T13:00:00Z'),
        departureLocalDate: '2099-01-01',
      });

      type MinePage = {
        when: string;
        items: { flightNumber: string }[];
        meta: object;
      };
      const body = (await mine().expect(200)).body as MinePage;
      expect(body.when).toBe('upcoming');
      expect(body.items.map((f) => f.flightNumber)).toEqual(['MS100', 'MS101']);
      expect(body.items[0]).toMatchObject({
        id: soon._id.toString(),
        status: FlightStatus.SCHEDULED,
        cabins: [
          {
            cabinClass: 'Economy',
            totalSeats: 10,
            bookedSeats: 3,
            heldSeats: 2,
            seatsRemaining: 5,
          },
        ],
      });
      expect(body.meta).toEqual({
        page: 1,
        pageSize: 10,
        totalItems: 2,
        totalPages: 1,
      });

      const past = (await mine('?when=past').expect(200)).body as MinePage;
      expect(past.items.map((f) => f.flightNumber)).toEqual(['MS050']);
    });

    it('requires an assigned airline moderator and a valid query', async () => {
      await http().get('/api/flights/mine').expect(401);
      await mine('', UserRole.ADMIN).expect(403);
      await mine('', unassignedModerator.toString()).expect(403);
      await mine('?when=later').expect(400);
      await mine('?page=0').expect(400);
    });
  });

  describe('GET /api/flights/:id', () => {
    let flightId: string;
    const details = (id = flightId) => http().get(`/api/flights/${id}`);

    beforeEach(async () => {
      const response = await create().send(input).expect(201);
      flightId = (response.body as { id: string }).id;
    });

    it('returns public flight, cabin, and cancellation details with airport-local times', async () => {
      const configuredAirline = airlineRecords.get(airline.toString())!;
      configuredAirline.cancellationPolicy = {
        tiers: [
          {
            daysBeforeDeparture: 7,
            refundPercentage: 100,
            internalNote: 'private',
          },
          { daysBeforeDeparture: 0, refundPercentage: 0 },
        ],
      };

      const cabinResponse = await http()
        .post(`/api/flights/${flightId}/cabins`)
        .set('Cookie', `access_token=${moderator.toString()}`)
        .send({
          cabinClass: 'Economy',
          price: 4500,
          totalSeats: 120,
          freeBaggageAllowance: 1,
          maxWeightPerBagKg: 23,
        })
        .expect(201);
      const { id: cabinId } = cabinResponse.body as { id: string };
      const cabin = findFlight(flightId)!.cabins[0];
      cabin.bookedSeats = 100;
      cabin.heldSeats = 10;

      await details()
        .expect(200)
        .expect({
          id: flightId,
          flightNumber: 'MS777',
          status: 'Scheduled',
          airline: {
            id: airline.toString(),
            name: 'EgyptAir',
            code: 'MS',
            logoUrl: '/api/airlines/logos/example.png',
            isActive: true,
          },
          departureAirport: {
            iata: 'CAI',
            name: 'Cairo International Airport',
            cityId: 'cairo',
            countryCode: 'EG',
            timeZone: 'Africa/Cairo',
          },
          arrivalAirport: {
            iata: 'LHR',
            name: 'Heathrow Airport',
            cityId: 'london',
            countryCode: 'GB',
            timeZone: 'Europe/London',
          },
          departureTimeUtc: '2027-06-15T07:00:00.000Z',
          arrivalTimeUtc: '2027-06-15T12:30:00.000Z',
          departureTimeLocal: '2027-06-15T10:00:00',
          arrivalTimeLocal: '2027-06-15T13:30:00',
          durationMinutes: 330,
          currency: 'EGP',
          cabins: [
            {
              id: cabinId,
              cabinClass: 'Economy',
              totalSeats: 120,
              price: 4500,
              currency: 'EGP',
              freeBaggageAllowance: 1,
              maxWeightPerBagKg: 23,
              availableSeats: 10,
            },
          ],
          cancellationPolicy: {
            tiers: [
              { daysBeforeDeparture: 7, refundPercentage: 100 },
              { daysBeforeDeparture: 0, refundPercentage: 0 },
            ],
          },
        });
    });

    it('returns null for an unconfigured cancellation policy and no cabins for a new flight', async () => {
      const response = await details().expect(200);
      expect(response.body).toMatchObject({
        cancellationPolicy: null,
        cabins: [],
      });
    });

    it('reports departed status after the scheduled time and preserves cancelled status', async () => {
      const flight = findFlight(flightId)!;
      jest.mocked(Date.now).mockReturnValue(flight.departureTimeUtc.getTime());
      const departed = await details().expect(200);
      expect(departed.body).toMatchObject({ status: 'Departed' });

      flight.status = FlightStatus.CANCELLED;
      const cancelled = await details().expect(200);
      expect(cancelled.body).toMatchObject({ status: 'Cancelled' });
    });

    it('rejects malformed flight IDs and returns 404 for a missing flight or airline', async () => {
      await details('not-an-id').expect(400);
      await details(new Types.ObjectId().toString()).expect(404);
      airlineRecords.delete(airline.toString());
      await details().expect(404);
    });
  });

  describe('GET /api/flights/search', () => {
    const query = {
      departureAirport: ' cai ',
      arrivalAirport: 'lhr',
      departureDate: '2027-11-22',
      passengers: 2,
    };
    const search = () => http().get('/api/flights/search');
    const typedQuery = {
      ...query,
      passengers: undefined,
      adults: 1,
      children: 1,
      infants: 1,
    };
    const outboundItem: FlightSearchPage['items'][number] = {
      _id: new Types.ObjectId(),
      flightNumber: 'MS777',
      departureAirport: 'CAI',
      arrivalAirport: 'LHR',
      departureTimeUtc: new Date('2027-11-21T22:40:00Z'),
      arrivalTimeUtc: new Date('2027-11-22T04:00:00Z'),
      airline: { _id: airline, code: 'MS', name: 'EgyptAir' },
      cabins: [
        {
          _id: new Types.ObjectId(),
          cabinClass: 'Economy',
          price: 17.4,
          availableSeats: 2,
        },
      ],
    };

    it('FLT-27: filters by airline before paging and quotes current policies', async () => {
      await search()
        .query({ ...typedQuery, airlineId: 'bad' })
        .expect(400);
      searchResults.mockResolvedValueOnce([
        {
          items: [
            {
              ...outboundItem,
              airline: {
                ...outboundItem.airline,
                baggagePolicy: {
                  extraBagPrice: 200,
                  maxExtraBagsPerPassenger: 2,
                },
                cancellationPolicy: {
                  tiers: [{ daysBeforeDeparture: 3, refundPercentage: 70 }],
                },
              },
              cabins: [
                {
                  ...outboundItem.cabins[0],
                  freeBaggageAllowance: 1,
                  maxWeightPerBagKg: 23,
                },
              ],
            },
          ],
          totals: [{ count: 11 }],
        },
      ]);
      const response = await search()
        .query({ ...typedQuery, airlineId: airline.toString(), page: 2 })
        .expect(200);
      expect(flightModel.aggregate.mock.calls[0][0][0]).toMatchObject({
        $match: { airlineId: airline },
      });
      expect(response.body.totalPages).toBe(2);
      expect(response.body.items[0]).toMatchObject({
        cancellationTiers: [{ hoursBeforeDeparture: 72, refundPercentage: 70 }],
        cabins: [
          {
            baggage: {
              includedBags: 1,
              maxKgPerBag: 23,
              extraBagPrice: 200,
              maxExtraBags: 2,
            },
          },
        ],
      });
    });

    it('FLT-22: frees the seats of expired holds first, and still answers when that fails', async () => {
      searchResults.mockResolvedValue([]);
      await search().query(query).expect(200);
      expect(releaseExpiredHolds).toHaveBeenCalledTimes(1);
      expect(releaseExpiredHolds.mock.invocationCallOrder[0]).toBeLessThan(
        searchResults.mock.invocationCallOrder.at(-1)!,
      );
      releaseExpiredHolds.mockRejectedValueOnce(new Error('busy'));
      await search().query(query).expect(200);
    });

    it('returns selectable cabins and displays both airport-local times without a login', async () => {
      const flightId = new Types.ObjectId();
      const cabinId = new Types.ObjectId();
      searchResults.mockResolvedValueOnce([
        {
          items: [
            {
              _id: flightId,
              flightNumber: 'MS777',
              departureAirport: 'CAI',
              arrivalAirport: 'LHR',
              departureTimeUtc: new Date('2027-11-21T22:40:00Z'),
              arrivalTimeUtc: new Date('2027-11-22T04:00:00Z'),
              airline: { _id: airline, code: 'MS', name: 'EgyptAir' },
              cabins: [
                {
                  _id: cabinId,
                  cabinClass: 'Economy',
                  price: 4500,
                  availableSeats: 2,
                },
              ],
            },
          ],
          totals: [{ count: 11 }],
        },
      ]);

      await search()
        .query({ ...query, page: 2 })
        .expect(200)
        .expect({
          items: [
            {
              id: flightId.toString(),
              flightNumber: 'MS777',
              departureAirport: 'CAI',
              arrivalAirport: 'LHR',
              departureTimeUtc: '2027-11-21T22:40:00.000Z',
              arrivalTimeUtc: '2027-11-22T04:00:00.000Z',
              departureTimeLocal: '2027-11-22T00:40:00',
              arrivalTimeLocal: '2027-11-22T04:00:00',
              departureTimeZone: 'Africa/Cairo',
              arrivalTimeZone: 'Europe/London',
              currency: 'EGP',
              airline: { id: airline.toString(), code: 'MS', name: 'EgyptAir' },
              cabins: [
                {
                  id: cabinId.toString(),
                  cabinClass: 'Economy',
                  price: 4500,
                  availableSeats: 2,
                },
              ],
            },
          ],
          total: 11,
          page: 2,
          pageSize: 10,
          totalPages: 2,
        });

      const [pipeline] = flightModel.aggregate.mock.calls[0];
      expect(pipeline[0]).toEqual({
        $match: {
          departureAirport: 'CAI',
          arrivalAirport: 'LHR',
          departureLocalDate: '2027-11-22',
          status: FlightStatus.SCHEDULED,
          // A full ten-minute hold must fit strictly before departure.
          departureTimeUtc: { $gt: new Date('2026-11-20T00:10:00Z') },
        },
      });
      expect(pipeline).toContainEqual({ $match: { 'airline.isActive': true } });
      expect(pipeline).toContainEqual({
        $match: { 'cabins.0': { $exists: true } },
      });
      const facet = pipeline.find((stage) => '$facet' in stage);
      expect(facet?.$facet.items.slice(0, 2)).toEqual([
        { $skip: 10 },
        { $limit: 10 },
      ]);
    });

    it('returns a clear empty response on the default page', async () => {
      searchResults.mockResolvedValueOnce([{ items: [], totals: [] }]);
      await search().query(query).expect(200).expect({
        items: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
        message: 'No flights found',
      });
    });

    it('counts only seated passengers and applies both infant pricing and the cabin filter', async () => {
      searchResults.mockResolvedValueOnce([
        { items: [outboundItem], totals: [{ count: 1 }] },
      ]);
      const response = await search()
        .query({ ...typedQuery, cabinClass: 'Economy' })
        .expect(200);
      expect(response.body).toMatchObject({
        passengers: { adults: 1, children: 1, infants: 1, seatsRequired: 2 },
        items: [
          {
            cabins: [
              {
                cabinClass: 'Economy',
                price: 17.4,
                availableSeats: 2,
                infantFare: 1.74,
                totalFare: 36.54,
              },
            ],
          },
        ],
      });
      expect(flightModel.aggregate.mock.calls[0][0]).toContainEqual({
        $set: {
          cabins: {
            $filter: {
              input: '$cabins',
              as: 'cabin',
              cond: {
                $and: [
                  { $gte: ['$$cabin.availableSeats', 2] },
                  { $eq: ['$$cabin.cabinClass', 'Economy'] },
                ],
              },
            },
          },
        },
      });
    });

    it('applies an inclusive price range to the same cabin as the seat and class filters', async () => {
      searchResults.mockResolvedValueOnce([
        { items: [outboundItem], totals: [{ count: 1 }] },
      ]);
      const response = await search()
        .query({
          ...typedQuery,
          cabinClass: 'Economy',
          minPrice: '17.40',
          maxPrice: '17.4',
        })
        .expect(200);
      expect(response.body).toMatchObject({
        items: [{ cabins: [{ cabinClass: 'Economy', price: 17.4 }] }],
        total: 1,
      });
      expect(flightModel.aggregate.mock.calls[0][0]).toContainEqual({
        $set: {
          cabins: {
            $filter: {
              input: '$cabins',
              as: 'cabin',
              cond: {
                $and: [
                  { $gte: ['$$cabin.availableSeats', 2] },
                  { $eq: ['$$cabin.cabinClass', 'Economy'] },
                  { $gte: ['$$cabin.price', 17.4] },
                  { $lte: ['$$cabin.price', 17.4] },
                ],
              },
            },
          },
        },
      });
    });

    it.each([
      ['price', { $min: '$cabins.price' }],
      ['duration', { $subtract: ['$arrivalTimeUtc', '$departureTimeUtc'] }],
    ])('sorts by %s before selecting a page', async (sortBy, expression) => {
      searchResults.mockResolvedValueOnce([{ items: [], totals: [] }]);
      await search()
        .query({ ...query, page: 2, sortBy })
        .expect(200);

      const stages = flightModel.aggregate.mock.calls[0][0];
      expect(stages.slice(-3, -1)).toEqual([
        { $set: { sortValue: expression } },
        { $sort: { sortValue: 1, departureTimeUtc: 1, _id: 1 } },
      ]);
      expect(
        stages.find((stage) => '$facet' in stage)?.$facet.items[0],
      ).toEqual({ $skip: 10 });
    });

    it('supports explicitly sorting by departure time', async () => {
      searchResults.mockResolvedValueOnce([{ items: [], totals: [] }]);
      await search()
        .query({ ...query, sortBy: 'departureTime' })
        .expect(200);
      expect(flightModel.aggregate.mock.calls[0][0][1]).toEqual({
        $sort: { departureTimeUtc: 1, _id: 1 },
      });
    });

    it('rejects a reversed price range before querying flights', async () => {
      await search()
        .query({ ...query, minPrice: 100, maxPrice: 50 })
        .expect(400)
        .expect(({ body }: { body: { message: string } }) => {
          expect(body.message).toBe('minPrice cannot exceed maxPrice');
        });
      expect(flightModel.aggregate).not.toHaveBeenCalled();
    });

    it('returns both directions with reversed airports, compatible times, and separate pagination', async () => {
      const returnDeparture = new Date('2027-11-22T15:00:00Z');
      const returnArrival = new Date('2027-11-22T20:00:00Z');
      searchResults
        .mockResolvedValueOnce([
          {
            earliestArrival: outboundItem.arrivalTimeUtc,
            latestDeparture: outboundItem.departureTimeUtc,
          },
        ])
        .mockResolvedValueOnce([
          { earliestArrival: returnArrival, latestDeparture: returnDeparture },
        ])
        .mockResolvedValueOnce([
          { items: [outboundItem], totals: [{ count: 1 }] },
        ])
        .mockResolvedValueOnce([
          {
            items: [
              {
                ...outboundItem,
                departureAirport: 'LHR',
                arrivalAirport: 'CAI',
                departureTimeUtc: returnDeparture,
                arrivalTimeUtc: returnArrival,
              },
            ],
            totals: [{ count: 11 }],
          },
        ]);

      const response = await search()
        .query({
          ...typedQuery,
          returnDate: '2027-11-22',
          returnPage: 2,
          minPrice: 5,
          maxPrice: 50,
          sortBy: 'price',
        })
        .expect(200);
      expect(response.body).toMatchObject({
        tripType: 'round-trip',
        passengers: { adults: 1, children: 1, infants: 1, seatsRequired: 2 },
        outbound: { page: 1, total: 1 },
        return: {
          page: 2,
          total: 11,
          items: [
            {
              departureAirport: 'LHR',
              arrivalAirport: 'CAI',
              departureTimeLocal: '2027-11-22T15:00:00',
              arrivalTimeLocal: '2027-11-22T22:00:00',
              departureTimeZone: 'Europe/London',
              arrivalTimeZone: 'Africa/Cairo',
            },
          ],
        },
      });
      const outboundStages = flightModel.aggregate.mock.calls[2][0];
      const returnStages = flightModel.aggregate.mock.calls[3][0];
      expect(outboundStages[0]).toMatchObject({
        $match: { arrivalTimeUtc: { $lt: returnDeparture } },
      });
      expect(returnStages[0]).toMatchObject({
        $match: {
          departureAirport: 'LHR',
          arrivalAirport: 'CAI',
          departureLocalDate: '2027-11-22',
          departureTimeUtc: { $gt: outboundItem.arrivalTimeUtc },
        },
      });
      expect(
        returnStages.find((stage) => '$facet' in stage)?.$facet.items[0],
      ).toEqual({ $skip: 10 });
      for (const [stages] of flightModel.aggregate.mock.calls) {
        expect(stages).toContainEqual({
          $set: {
            cabins: {
              $filter: {
                input: '$cabins',
                as: 'cabin',
                cond: {
                  $and: [
                    { $gte: ['$$cabin.availableSeats', 2] },
                    { $gte: ['$$cabin.price', 5] },
                    { $lte: ['$$cabin.price', 50] },
                  ],
                },
              },
            },
          },
        });
      }
      for (const stages of [outboundStages, returnStages]) {
        expect(stages).toContainEqual({
          $sort: { sortValue: 1, departureTimeUtc: 1, _id: 1 },
        });
      }
    });

    it('reports no round trip when the latest return leaves before the earliest arrival', async () => {
      searchResults
        .mockResolvedValueOnce([
          {
            earliestArrival: outboundItem.arrivalTimeUtc,
            latestDeparture: outboundItem.departureTimeUtc,
          },
        ])
        .mockResolvedValueOnce([
          {
            earliestArrival: new Date('2027-11-22T08:00Z'),
            latestDeparture: new Date('2027-11-22T03:00Z'),
          },
        ]);
      const response = await search()
        .query({ ...query, returnDate: '2027-11-22' })
        .expect(200);
      expect(response.body).toMatchObject({
        outbound: { items: [], total: 0 },
        return: { items: [], total: 0 },
        message: 'No compatible round-trip flights found',
      });
      expect(flightModel.aggregate).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['identical airports', { arrivalAirport: 'CAI' }],
      ['unseeded airports', { arrivalAirport: 'AAA' }],
      ['a malformed airport code', { departureAirport: 'C1I' }],
      ['an impossible date', { departureDate: '2027-02-30' }],
      ['an invalid date format', { departureDate: '2027-11-22T00:00Z' }],
      ['a missing passenger count', { passengers: undefined }],
      ['zero passengers', { passengers: 0 }],
      ['a fractional passenger count', { passengers: 2.5 }],
      ['an invalid page', { page: 0 }],
      ['an unsafe page', { page: Number.MAX_SAFE_INTEGER }],
      ['mixed passenger count formats', { adults: 1 }],
      ['infants without an adult', { passengers: undefined, infants: 1 }],
      [
        'more infants than adults',
        { passengers: undefined, adults: 1, infants: 2 },
      ],
      [
        'an overflowing seat count',
        {
          passengers: undefined,
          adults: Number.MAX_SAFE_INTEGER,
          children: 1,
        },
      ],
      ['an invalid return date', { returnDate: '2027-02-30' }],
      ['a return page without a return date', { returnPage: 2 }],
      ['an unsupported cabin class', { cabinClass: 'Luxury' }],
      ['a negative minimum price', { minPrice: -1 }],
      ['a nonnumeric maximum price', { maxPrice: 'free' }],
      ['a blank price', { maxPrice: '' }],
      ['an unsupported sort field', { sortBy: 'arrivalTime' }],
    ])('rejects %s without querying flights', async (_label, params) => {
      await search()
        .query({ ...query, ...params })
        .expect(400);
      expect(flightModel.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('PATCH /api/flights/:id', () => {
    let flightId: string;
    const patch = (actor = moderator.toString(), id = flightId) =>
      http().patch(`/api/flights/${id}`).set('Cookie', `access_token=${actor}`);
    const revisedTimes = {
      departureLocalDateTime: '2027-06-16T00:15',
      arrivalLocalDateTime: '2027-06-16T04:00',
    };

    beforeEach(async () => {
      const response = await create().send(input).expect(201);
      flightId = (response.body as { id: string }).id;
    });

    it('converts revised local times to UTC and updates the search date', async () => {
      const response = await patch().send(revisedTimes).expect(200);
      expect(response.body).toMatchObject({
        id: flightId,
        flightNumber: input.flightNumber,
        departureTimeUtc: '2027-06-15T21:15:00.000Z',
        arrivalTimeUtc: '2027-06-16T03:00:00.000Z',
        departureLocalDate: '2027-06-16',
      });
      expect(insertNotifications).not.toHaveBeenCalled();
    });

    it('allows an airport-only edit before bookings and preserves the UTC instant', async () => {
      await patch()
        .send({ departureLocalDateTime: '2027-06-15T00:40' })
        .expect(200);
      const response = await patch()
        .send({ departureAirport: ' jfk ' })
        .expect(200);
      expect(response.body).toMatchObject({
        departureAirport: 'JFK',
        departureTimeUtc: '2027-06-14T21:40:00.000Z',
        departureLocalDate: '2027-06-14',
      });
    });

    it('checks the moderator, flight ID, and scheduled status', async () => {
      await http()
        .patch(`/api/flights/${flightId}`)
        .send(revisedTimes)
        .expect(401);
      await patch(otherModerator.toString()).send(revisedTimes).expect(403);
      await patch(moderator.toString(), 'not-an-id')
        .send(revisedTimes)
        .expect(400);
      await patch(moderator.toString(), new Types.ObjectId().toString())
        .send(revisedTimes)
        .expect(404);
      findFlight(flightId)!.status = FlightStatus.CANCELLED;
      await patch().send(revisedTimes).expect(409);
    });

    it('rejects invalid fields and invalid local schedules', async () => {
      for (const change of [
        {},
        { flightNumber: 'MS999' },
        { departureAirport: null },
        { departureAirport: 'AAA' },
        { departureAirport: 'LHR' },
        { departureLocalDateTime: '2026-11-19T23:00' },
        { arrivalLocalDateTime: '2027-06-15T07:00' },
      ]) {
        await patch().send(change).expect(400);
      }
      expect(findFlight(flightId)?.departureAirport).toBe('CAI');
    });

    it('preserves the unique flight number and local date constraint', async () => {
      await create()
        .send({ ...input, ...revisedTimes })
        .expect(201);
      await patch().send(revisedTimes).expect(409);
      expect(findFlight(flightId)?.departureLocalDate).toBe('2027-06-15');
    });

    it('blocks airport changes after any booking, including during a racing write', async () => {
      beforeScheduleUpdate.mockImplementationOnce(() => {
        findFlight(flightId)!.hasBookings = true;
      });
      await patch().send({ departureAirport: 'JFK' }).expect(409);
      await patch().send({ departureAirport: 'JFK' }).expect(409);
      expect(findFlight(flightId)?.departureAirport).toBe('CAI');
      expect(confirmedUserIds).not.toHaveBeenCalled();
    });

    it('stores a single schedule notification per confirmed recipient in the transaction', async () => {
      findFlight(flightId)!.hasBookings = true;
      const first = new Types.ObjectId();
      const second = new Types.ObjectId();
      confirmedUserIds.mockResolvedValueOnce([first, second, first]);

      await patch().send(revisedTimes).expect(200);
      expect(confirmedUserIds).toHaveBeenCalledWith(
        new Types.ObjectId(flightId),
        transactionSession,
      );
      expect(insertNotifications).toHaveBeenCalledTimes(1);
      expect(sendNotificationEmail).toHaveBeenCalledTimes(2);
      expect(sendNotificationEmail).toHaveBeenCalledWith(
        first.toString(),
        expect.objectContaining({ type: 'flight_schedule_changed' }),
      );
      const [docs, options] = insertNotifications.mock.calls[0];
      expect(options).toEqual({ session: transactionSession });
      expect(docs.map(({ userId }) => userId?.toString())).toEqual([
        first.toString(),
        second.toString(),
      ]);
      expect(docs[0]).toMatchObject({
        type: 'flight_schedule_changed',
        readAt: null,
        data: {
          flightId,
          departureTimeUtc: '2027-06-15T21:15:00.000Z',
          arrivalTimeUtc: '2027-06-16T03:00:00.000Z',
        },
      });

      await patch().send(revisedTimes).expect(200);
      expect(insertNotifications).toHaveBeenCalledTimes(1);
    });

    it('rolls back the schedule if its notification write fails', async () => {
      findFlight(flightId)!.hasBookings = true;
      confirmedUserIds.mockResolvedValueOnce([new Types.ObjectId()]);
      insertNotifications.mockRejectedValueOnce(
        new ServiceUnavailableException(),
      );

      await patch().send(revisedTimes).expect(503);
      expect(sendNotificationEmail).not.toHaveBeenCalled();
      expect(findFlight(flightId)?.departureLocalDate).toBe('2027-06-15');
    });
  });

  describe('POST /api/flights/:id/cabins', () => {
    let flightId: string;
    const cabin = {
      cabinClass: 'Economy',
      totalSeats: 120,
      price: 4500.5,
      freeBaggageAllowance: 0,
      maxWeightPerBagKg: 23,
    };
    const add = (actor = moderator.toString(), id = flightId) =>
      http()
        .post(`/api/flights/${id}/cabins`)
        .set('Cookie', `access_token=${actor}`);

    beforeEach(async () => {
      const response = await create().send(input).expect(201);
      flightId = (response.body as { id: string }).id;
    });

    it('adds the four supported classes with stable cabin IDs', async () => {
      const classes = ['Economy', 'Premium Economy', 'Business', 'First'];
      const ids = new Set<string>();
      for (const cabinClass of classes) {
        const details = { ...cabin, cabinClass };
        const response = await add().send(details).expect(201);
        const { id, ...actual } = response.body as { id: string };
        expect(id).toMatch(/^[0-9a-f]{24}$/);
        expect(actual).toEqual({ ...details, currency: 'EGP' });
        ids.add(id);
      }
      const flight = findFlight(flightId);
      expect(flight?.cabins.map(({ cabinClass }) => cabinClass)).toEqual(
        classes,
      );
      expect(ids.size).toBe(4);
      expect(flight?.cabins.map(({ _id }) => _id.toString())).toEqual([...ids]);
    });

    it('enforces authentication, ownership, and valid flight IDs', async () => {
      await http()
        .post(`/api/flights/${flightId}/cabins`)
        .send(cabin)
        .expect(401);
      await add(UserRole.ADMIN).send(cabin).expect(403);
      await add(otherModerator.toString()).send(cabin).expect(403);
      await add(unassignedModerator.toString()).send(cabin).expect(403);
      await add(moderator.toString(), 'not-an-id').send(cabin).expect(400);
      await add(moderator.toString(), new Types.ObjectId().toString())
        .send(cabin)
        .expect(404);
      expect(findFlight(flightId)?.cabins).toHaveLength(0);
    });

    it.each([
      ['an unsupported cabin class', { cabinClass: 'Luxury' }],
      ['zero seats', { totalSeats: 0 }],
      ['fractional seats', { totalSeats: 2.5 }],
      ['a string seat count', { totalSeats: '120' }],
      ['a non-positive price', { price: 0 }],
      ['a negative free baggage allowance', { freeBaggageAllowance: -1 }],
      ['a fractional free baggage allowance', { freeBaggageAllowance: 0.5 }],
      ['a non-positive baggage weight', { maxWeightPerBagKg: 0 }],
      ['a null baggage weight', { maxWeightPerBagKg: null }],
    ])('rejects %s', async (_label, fields) => {
      await add()
        .send({ ...cabin, ...fields })
        .expect(400);
      expect(findFlight(flightId)?.cabins).toHaveLength(0);
    });

    it('blocks changes once the flight is cancelled or has departed', async () => {
      const flight = findFlight(flightId)!;
      flight.status = FlightStatus.CANCELLED;
      await add().send(cabin).expect(409);
      flight.status = FlightStatus.SCHEDULED;
      flight.departureTimeUtc = new Date(Date.now() - 1);
      await add().send(cabin).expect(409);
      expect(flight.cabins).toHaveLength(0);
    });

    it('never adds the same class twice, even on concurrent requests', async () => {
      const responses = await Promise.all([
        add().send(cabin),
        add().send(cabin),
      ]);
      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(findFlight(flightId)?.cabins).toHaveLength(1);
      await add().send(cabin).expect(409);
    });
  });

  describe('PATCH /api/flights/:id/cabins/:cabinId', () => {
    let flightId: string;
    let cabinId: string;
    const patch = (actor = moderator.toString(), id = cabinId) =>
      http()
        .patch(`/api/flights/${flightId}/cabins/${id}`)
        .set('Cookie', `access_token=${actor}`);

    beforeEach(async () => {
      const flight = await create().send(input).expect(201);
      flightId = (flight.body as { id: string }).id;
      const cabin = await http()
        .post(`/api/flights/${flightId}/cabins`)
        .set('Cookie', `access_token=${moderator.toString()}`)
        .send({
          cabinClass: 'Economy',
          totalSeats: 120,
          price: 4500,
          freeBaggageAllowance: 1,
          maxWeightPerBagKg: 23,
        })
        .expect(201);
      cabinId = (cabin.body as { id: string }).id;
    });

    it('changes only the selected price and keeps the cabin ID', async () => {
      await patch().send({ price: 5000 }).expect(200).expect({
        id: cabinId,
        cabinClass: 'Economy',
        totalSeats: 120,
        price: 5000,
        currency: 'EGP',
        freeBaggageAllowance: 1,
        maxWeightPerBagKg: 23,
      });
    });

    it('allows capacity equal to booked plus held seats and rejects anything lower', async () => {
      const cabin = findFlight(flightId)!.cabins[0];
      cabin.bookedSeats = 12;
      cabin.heldSeats = 4;
      await patch().send({ totalSeats: 15, price: 5000 }).expect(409);
      expect(cabin.price).toBe(4500);
      const accepted = await patch().send({ totalSeats: 16 }).expect(200);
      expect(accepted.body).toMatchObject({ totalSeats: 16 });
      expect(cabin.bookedSeats).toBe(12);
      expect(cabin.heldSeats).toBe(4);
    });

    it('refuses the write when holds change after the capacity check', async () => {
      const cabin = findFlight(flightId)!.cabins[0];
      beforeCabinUpdate.mockImplementationOnce(() => {
        cabin.heldSeats = 30;
      });
      await patch().send({ totalSeats: 20, price: 5000 }).expect(409);
      expect(cabin.totalSeats).toBe(120);
      expect(cabin.price).toBe(4500);
    });

    it('treats missing counters on an older cabin as zero', async () => {
      const cabin = findFlight(flightId)!.cabins[0];
      Object.assign(cabin, { bookedSeats: undefined, heldSeats: undefined });
      const updated = await patch().send({ totalSeats: 1 }).expect(200);
      expect(updated.body).toMatchObject({ totalSeats: 1 });
    });

    it('checks ownership, schedule status, and the cabin ID', async () => {
      await patch(otherModerator.toString()).send({ price: 5000 }).expect(403);
      await patch(moderator.toString(), 'not-an-id')
        .send({ price: 5000 })
        .expect(400);
      await patch(moderator.toString(), new Types.ObjectId().toString())
        .send({ price: 5000 })
        .expect(404);
      findFlight(flightId)!.status = FlightStatus.CANCELLED;
      await patch().send({ price: 5000 }).expect(409);
    });

    it('rejects empty updates, nulls, and client-supplied counters', async () => {
      await patch().send({}).expect(400);
      await patch().send({ totalSeats: null }).expect(400);
      await patch().send({ totalSeats: 1.5 }).expect(400);
      await patch().send({ price: 0 }).expect(400);
      await patch().send({ bookedSeats: 0, heldSeats: 0 }).expect(400);
    });
  });
});
