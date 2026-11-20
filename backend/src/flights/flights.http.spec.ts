import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { mongo, Mongoose, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthService } from '../auth/auth.service';
import { ITINERARY_AIRPORT_MODEL } from '../itineraries/schemas/reference-data.schema';
import { UserRole } from '../users/schemas/user.schema';
import { FlightsController } from './flights.controller';
import { FlightsService } from './flights.service';
import { Flight, FlightSchema } from './schemas/flight.schema';

describe('POST /api/flights', () => {
  let app: INestApplication<App>;
  const FlightModel = new Mongoose().model(Flight.name, FlightSchema);
  const stored = new Map<string, Flight>();
  const moderator = new Types.ObjectId();
  const otherModerator = new Types.ObjectId();
  const unassignedModerator = new Types.ObjectId();
  const conflictingModerator = new Types.ObjectId();
  const airline = new Types.ObjectId();
  const otherAirline = new Types.ObjectId();
  const assignments = new Map([
    [moderator.toString(), [airline]],
    [otherModerator.toString(), [otherAirline]],
    [conflictingModerator.toString(), [airline, otherAirline]],
  ]);
  const airportRecords = [
    { iata_code: 'CAI', time_zone: 'Africa/Cairo' },
    { iata_code: 'LHR', time_zone: 'Europe/London' },
  ];
  const flightModel = {
    init: jest.fn(),
    create: async (input: Partial<Flight>) => {
      const flight = new FlightModel(input);
      await flight.validate();
      const key = [
        flight.airlineId.toString(),
        flight.flightNumber,
        flight.departureLocalDate,
      ].join('/');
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
    collection: jest.fn((name: string) => {
      if (name !== 'airlines')
        throw new Error(`Unexpected collection: ${name}`);
      return {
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
});
