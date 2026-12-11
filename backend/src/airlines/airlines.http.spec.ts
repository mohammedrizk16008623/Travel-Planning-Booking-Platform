import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { mongo, Mongoose, Types } from 'mongoose';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthService } from '../auth/auth.service';
import { UserRole } from '../users/schemas/user.schema';
import { AirlinesController } from './airlines.controller';
import { AirlinesService } from './airlines.service';
import { Airline, AirlineSchema } from './schemas/airline.schema';
import type { AirlineDocument } from './schemas/airline.schema';
import { AirlineLogoStorageService } from './storage/airline-logo-storage.service';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZwAAAABJRU5ErkJggg==',
  'base64',
);

describe('Airline profiles (HTTP)', () => {
  let app: INestApplication<App>;
  let uploads: string;
  const AirlineModel = new Mongoose().model(Airline.name, AirlineSchema);
  const storedAirlines = new Map<string, AirlineDocument>();
  const assignedModerator = new Types.ObjectId();
  const otherModerator = new Types.ObjectId();
  const roles = new Map<string, UserRole>();
  const findById = (id: string) =>
    [...storedAirlines.values()].find((airline) => airline._id.equals(id));

  function requireUniqueCode(airline: AirlineDocument) {
    const existing = storedAirlines.get(airline.code);
    if (existing && !existing._id.equals(airline._id)) {
      throw new mongo.MongoServerError({
        code: 11000,
        errmsg: 'Duplicate airline code',
      });
    }
  }

  const airlineModel = {
    init: jest.fn(),
    find: jest.fn((filter: { moderatorId: string }) => ({
      limit: (count: number) => ({
        exec: () =>
          Promise.resolve(
            [...storedAirlines.values()]
              .filter((airline) =>
                airline.moderatorId?.equals(filter.moderatorId),
              )
              .slice(0, count),
          ),
      }),
    })),
    findById: jest.fn((id: string) => ({
      exec: () => Promise.resolve(findById(id) ?? null),
    })),
    findOneAndUpdate: jest.fn(
      (
        filter: { _id: string; moderatorId: string; logoUrl?: string | null },
        update: { $set: Partial<Airline> },
      ) => ({
        exec: async () => {
          const current = findById(filter._id);
          if (!current?.moderatorId?.equals(filter.moderatorId)) return null;
          if ('logoUrl' in filter && filter.logoUrl !== current.logoUrl) {
            return null;
          }
          const updated = new AirlineModel({
            ...current.toObject(),
            ...update.$set,
          });
          await updated.validate();
          requireUniqueCode(updated);
          storedAirlines.delete(current.code);
          storedAirlines.set(updated.code, updated);
          return updated;
        },
      }),
    ),
    create: async (profile: Partial<Airline>) => {
      const airline = new AirlineModel(profile);
      await airline.validate();
      requireUniqueCode(airline);
      storedAirlines.set(airline.code, airline);
      return airline;
    },
  };

  beforeAll(async () => {
    uploads = await mkdtemp(join(tmpdir(), 'travel-airline-logos-'));
    await mkdir(join(uploads, 'airlines'));
    const module = await Test.createTestingModule({
      controllers: [AirlinesController],
      providers: [
        AirlinesService,
        AirlineLogoStorageService,
        { provide: getModelToken(Airline.name), useValue: airlineModel },
        { provide: ConfigService, useValue: { get: () => uploads } },
        {
          provide: AuthService,
          useValue: {
            verifyAccessToken: (token: string) => ({
              userId: token,
              sessionId: 'test-session',
            }),
            getAuthenticatedUser: (userId: string) => ({
              role:
                roles.get(userId) ??
                (assignedModerator.equals(userId) ||
                otherModerator.equals(userId)
                  ? UserRole.AIRLINE_MODERATOR
                  : userId),
            }),
          },
        },
      ],
    }).compile();

    app = module.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  const http = () => request(app.getHttpServer());
  const create = () =>
    http().post('/api/airlines').set('Cookie', 'access_token=admin');

  it('requires an authenticated administrator', async () => {
    const profile = { name: 'EgyptAir', code: 'MS' };
    await http().post('/api/airlines').send(profile).expect(401);
    await http()
      .post('/api/airlines')
      .set('Cookie', `access_token=${UserRole.AIRLINE_MODERATOR}`)
      .send(profile)
      .expect(403);
  });

  it('stores a normalized active profile without a moderator or logo', async () => {
    expect(airlineModel.init).toHaveBeenCalledTimes(1);
    expect(
      AirlineSchema.indexes().some(
        ([keys, options]) => keys.code === 1 && options.unique === true,
      ),
    ).toBe(true);
    const response = await create()
      .send({ name: '  EgyptAir  ', code: ' ms ' })
      .expect(201);
    const { id, ...profile } = response.body as { id: string };
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expect(profile).toEqual({
      name: 'EgyptAir',
      code: 'MS',
      isActive: true,
      logoUrl: null,
    });
    expect(storedAirlines.get('MS')).toMatchObject({
      name: 'EgyptAir',
      moderatorId: null,
    });
  });

  it('rejects blank fields and prevents clients from setting internal fields', async () => {
    await create().send({ name: '  ', code: 'XX' }).expect(400);
    await create().send({ name: 'An airline', code: 42 }).expect(400);
    await create()
      .send({ name: 'An airline', code: 'XX', isActive: false })
      .expect(400);
  });

  it('serves the saved logo and removes the unused file on duplicate code', async () => {
    const upload = (code: string) =>
      create()
        .field('name', 'Emirates')
        .field('code', code)
        .attach('logo', PNG, 'image.png');

    const response = await upload('EK').expect(201);
    const { logoUrl } = response.body as { logoUrl: string };
    const files = await readdir(join(uploads, 'airlines'));
    const logo = await http()
      .get(logoUrl)
      .expect('Content-Type', 'image/png')
      .expect(200);
    expect(logo.body).toEqual(PNG);
    await upload('ek').expect(409);
    expect(await readdir(join(uploads, 'airlines'))).toEqual(files);
  });

  it('rejects fake, oversized, and multiple logos', async () => {
    const upload = () =>
      create().field('name', 'Test Airline').field('code', 'XX');
    await upload()
      .attach('logo', Buffer.from('not a PNG'), 'fake.png')
      .expect(400);
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
    PNG.copy(oversized);
    await upload().attach('logo', oversized, 'large.png').expect(413);
    await upload()
      .attach('logo', PNG, 'first.png')
      .attach('logo', PNG, 'second.png')
      .expect(400);
    expect(storedAirlines.has('XX')).toBe(false);
  });

  it('accepts a logo at the 5 MB limit', async () => {
    const logo = Buffer.alloc(5 * 1024 * 1024);
    PNG.copy(logo);
    await create()
      .field('name', 'British Airways')
      .field('code', 'BA')
      .attach('logo', logo, 'image.png')
      .expect(201);
  });

  describe('GET /api/airlines/:id', () => {
    it('lets a guest read the profile created by an admin', async () => {
      const created = await create()
        .field('name', 'Lufthansa')
        .field('code', 'LH')
        .attach('logo', PNG, 'image.png')
        .expect(201);
      const profile = created.body as { id: string };

      await http()
        .get(`/api/airlines/${profile.id}`)
        .expect(200)
        .expect(profile);
    });

    it('returns the status of an inactive airline and keeps its moderator private', async () => {
      const airline = await airlineModel.create({
        name: 'Air France',
        code: 'AF',
        moderatorId: new Types.ObjectId(),
        isActive: false,
      });
      const id = airline._id.toString();

      await http().get(`/api/airlines/${id}`).expect(200).expect({
        id,
        name: 'Air France',
        code: 'AF',
        logoUrl: null,
        isActive: false,
      });
    });

    it('returns 400 for an invalid ID before querying the database', async () => {
      await http().get('/api/airlines/not-an-id').expect(400);
      expect(airlineModel.findById).not.toHaveBeenCalledWith('not-an-id');
    });

    it('returns 404 when the ID is valid and the airline does not exist', async () => {
      const id = new Types.ObjectId().toString();
      await http().get(`/api/airlines/${id}`).expect(404);
    });
  });

  describe('PATCH /api/airlines/:id', () => {
    let airlineId: string;
    let codeNumber = 0;
    const update = (id: string, moderatorId = assignedModerator.toString()) =>
      http()
        .patch(`/api/airlines/${id}`)
        .set('Cookie', `access_token=${moderatorId}`);

    beforeEach(async () => {
      const airline = await airlineModel.create({
        name: 'Test Airline',
        code: `TEST${++codeNumber}`,
        moderatorId: assignedModerator,
      });
      airlineId = airline._id.toString();
    });

    it('updates an assigned profile with trimmed fields and uppercase code', async () => {
      const profile = {
        id: airlineId,
        name: 'New Airline',
        code: 'NA',
        logoUrl: null,
        isActive: true,
      };
      await update(airlineId)
        .send({ name: '  New Airline ', code: ' na ' })
        .expect(200)
        .expect(profile);
      await http()
        .get(`/api/airlines/${airlineId}`)
        .expect(200)
        .expect(profile);
    });

    it('rejects guests, administrators, and moderators assigned elsewhere', async () => {
      const payload = { name: 'Other airline' };
      await http()
        .patch(`/api/airlines/${airlineId}`)
        .send(payload)
        .expect(401);
      await update(airlineId, UserRole.ADMIN).send(payload).expect(403);
      await update(airlineId, otherModerator.toString())
        .send(payload)
        .expect(403);
    });

    it('rejects invalid, missing, and unassigned airline IDs', async () => {
      await update('not-an-id').send({ name: 'New Airline' }).expect(400);
      await update(new Types.ObjectId().toString())
        .send({ name: 'New Airline' })
        .expect(404);
      const unassigned = await airlineModel.create({
        name: 'Unassigned Airline',
        code: 'UA',
      });
      await update(unassigned._id.toString())
        .send({ name: 'New Airline' })
        .expect(403);
    });

    it('rejects empty updates, nulls, and server-managed fields', async () => {
      await update(airlineId).send({}).expect(400);
      await update(airlineId).send({ name: null }).expect(400);
      await update(airlineId).send({ code: '  ' }).expect(400);
      await update(airlineId).send({ isActive: false }).expect(400);
      await update(airlineId).send({ moderatorId: null }).expect(400);
    });

    it('replaces a logo, cleans up the old file, and preserves other fields', async () => {
      const first = await update(airlineId)
        .attach('logo', PNG, 'first.png')
        .expect(200);
      const { logoUrl: firstUrl, code } = first.body as {
        logoUrl: string;
        code: string;
      };
      const second = await update(airlineId)
        .attach('logo', PNG, 'second.png')
        .expect(200);
      const { logoUrl: secondUrl } = second.body as { logoUrl: string };

      expect(secondUrl).not.toBe(firstUrl);
      await http().get(firstUrl).expect(404);
      await http()
        .get(secondUrl)
        .expect('Content-Type', 'image/png')
        .expect(200);
      await update(airlineId)
        .send({ name: 'Renamed Airline' })
        .expect(200)
        .expect({
          id: airlineId,
          name: 'Renamed Airline',
          code,
          logoUrl: secondUrl,
          isActive: true,
        });
    });

    it('rejects a duplicate code and cleans up the submitted logo', async () => {
      const existing = await airlineModel.create({
        name: 'Existing Airline',
        code: 'DUPE',
      });
      const files = await readdir(join(uploads, 'airlines'));
      await update(airlineId)
        .field('code', existing.code.toLowerCase())
        .attach('logo', PNG, 'duplicate.png')
        .expect(409);
      expect(await readdir(join(uploads, 'airlines'))).toEqual(files);
      expect(findById(airlineId)?.logoUrl).toBeNull();
    });

    it('returns 403 if the moderator assignment changes before the write', async () => {
      airlineModel.findOneAndUpdate.mockImplementationOnce(() => ({
        exec: () => {
          const airline = findById(airlineId);
          if (airline) airline.moderatorId = otherModerator;
          return Promise.resolve(null);
        },
      }));
      await update(airlineId).send({ name: 'Unauthorized rename' }).expect(403);
      expect(findById(airlineId)?.name).toBe('Test Airline');
    });

    it('preserves the current logo when a concurrent replacement wins', async () => {
      const current = await update(airlineId)
        .attach('logo', PNG, 'current.png')
        .expect(200);
      const { logoUrl } = current.body as { logoUrl: string };
      const files = await readdir(join(uploads, 'airlines'));
      airlineModel.findOneAndUpdate.mockReturnValueOnce({
        exec: () => Promise.resolve(null),
      });

      await update(airlineId).attach('logo', PNG, 'new.png').expect(409);
      expect(await readdir(join(uploads, 'airlines'))).toEqual(files);
      await http().get(logoUrl).expect(200);
    });
  });

  describe('PUT /api/airlines/:id/baggage-policy', () => {
    let airlineId: string;
    let fixture = 0;
    const policy = { extraBagPrice: 450, maxExtraBagsPerPassenger: 2 };
    const path = (id = airlineId) => `/api/airlines/${id}/baggage-policy`;
    const put = (actor = assignedModerator.toString(), id = airlineId) =>
      http().put(path(id)).set('Cookie', `access_token=${actor}`);

    beforeEach(async () => {
      const airline = await airlineModel.create({
        name: 'Baggage Policy Airline',
        code: `BP${++fixture}`,
        moderatorId: assignedModerator,
      });
      airlineId = airline._id.toString();
    });

    it('sets and replaces one policy, including a zero extra-bag limit', async () => {
      expect(findById(airlineId)?.baggagePolicy).toBeNull();
      await put().send(policy).expect(200).expect(policy);

      const replacement = { extraBagPrice: 575.5, maxExtraBagsPerPassenger: 0 };
      await put().send(replacement).expect(200).expect(replacement);
      await put().send(replacement).expect(200).expect(replacement);

      expect(findById(airlineId)?.toObject()).toMatchObject({
        name: 'Baggage Policy Airline',
        moderatorId: assignedModerator,
        baggagePolicy: replacement,
      });
      expect(findById(airlineId)?.toObject().baggagePolicy).toEqual(
        replacement,
      );
    });

    it('checks role, assignment, and airline ID before changing the policy', async () => {
      await http().put(path()).send(policy).expect(401);
      await put(UserRole.ADMIN).send(policy).expect(403);
      await put(otherModerator.toString()).send(policy).expect(403);
      await put(assignedModerator.toString(), 'not-an-id')
        .send(policy)
        .expect(400);
      await put(assignedModerator.toString(), new Types.ObjectId().toString())
        .send(policy)
        .expect(404);
      expect(findById(airlineId)?.baggagePolicy).toBeNull();
    });

    it.each([
      ['a missing price', { maxExtraBagsPerPassenger: 2 }],
      ['a missing bag count', { extraBagPrice: 450 }],
      ['a zero price', { ...policy, extraBagPrice: 0 }],
      ['a negative price', { ...policy, extraBagPrice: -1 }],
      ['a string price', { ...policy, extraBagPrice: '450' }],
      ['a negative bag count', { ...policy, maxExtraBagsPerPassenger: -1 }],
      ['a fractional bag count', { ...policy, maxExtraBagsPerPassenger: 1.5 }],
      ['a null bag count', { ...policy, maxExtraBagsPerPassenger: null }],
      ['an airline-wide weight override', { ...policy, maxWeightPerBagKg: 32 }],
    ])('rejects %s', async (_label, payload) => {
      await put().send(payload).expect(400);
      expect(findById(airlineId)?.baggagePolicy).toBeNull();
    });

    it('rejects a write if the airline has been reassigned', async () => {
      airlineModel.findOneAndUpdate.mockImplementationOnce(() => ({
        exec: () => {
          const airline = findById(airlineId);
          if (airline) airline.moderatorId = otherModerator;
          return Promise.resolve(null);
        },
      }));
      await put().send(policy).expect(403);
      expect(findById(airlineId)?.baggagePolicy).toBeNull();
    });
  });

  describe('GET /api/airlines/mine (FLT-01, FLT-08, FLT-09)', () => {
    const mineModerator = new Types.ObjectId();
    const get = (actor: string) =>
      http().get('/api/airlines/mine').set('Cookie', `access_token=${actor}`);

    it('returns the assigned airline with both policies, tiers highest first', async () => {
      const airline = await airlineModel.create({
        name: 'Mine Airline',
        code: 'MN1',
        moderatorId: mineModerator,
        baggagePolicy: { extraBagPrice: 40, maxExtraBagsPerPassenger: 2 },
        cancellationPolicy: {
          tiers: [
            { daysBeforeDeparture: 1, refundPercentage: 20 },
            { daysBeforeDeparture: 14, refundPercentage: 90 },
          ],
        },
      });
      roles.set(mineModerator.toString(), UserRole.AIRLINE_MODERATOR);

      const body = (await get(mineModerator.toString()).expect(200))
        .body as Record<string, unknown>;
      expect(body).toEqual({
        id: airline._id.toString(),
        name: 'Mine Airline',
        code: 'MN1',
        logoUrl: null,
        isActive: true,
        baggagePolicy: { extraBagPrice: 40, maxExtraBagsPerPassenger: 2 },
        cancellationPolicy: {
          tiers: [
            { daysBeforeDeparture: 14, refundPercentage: 90 },
            { daysBeforeDeparture: 1, refundPercentage: 20 },
          ],
        },
      });
      expect(body).not.toHaveProperty('moderatorId');
    });

    it('rejects guests and other roles, and answers 404 without an airline', async () => {
      await http().get('/api/airlines/mine').expect(401);
      await get(UserRole.ADMIN).expect(403);
      const unassigned = new Types.ObjectId().toString();
      roles.set(unassigned, UserRole.AIRLINE_MODERATOR);
      await get(unassigned).expect(404);
    });
  });

  describe('PUT /api/airlines/:id/cancellation-policy (FLT-09)', () => {
    let airlineId: string;
    let fixture = 0;
    const policy = {
      tiers: [
        { daysBeforeDeparture: 0, refundPercentage: 10 },
        { daysBeforeDeparture: 7, refundPercentage: 80.5 },
      ],
    };
    const path = () => `/api/airlines/${airlineId}/cancellation-policy`;
    const put = (actor = assignedModerator.toString()) =>
      http().put(path()).set('Cookie', `access_token=${actor}`);

    beforeEach(async () => {
      const airline = await airlineModel.create({
        name: 'Cancellation Policy Airline',
        code: `CP${++fixture}`,
        moderatorId: assignedModerator,
      });
      airlineId = airline._id.toString();
    });

    it('stores the tiers in descending order and supports clearing them', async () => {
      const ordered = { tiers: [...policy.tiers].reverse() };
      await put().send(policy).expect(200, ordered);
      expect(findById(airlineId)?.toObject().cancellationPolicy).toEqual(
        ordered,
      );

      await put().send({ tiers: [] }).expect(200, { tiers: [] });
      expect(findById(airlineId)?.toObject().cancellationPolicy).toEqual({
        tiers: [],
      });
    });

    it('requires the assigned airline moderator', async () => {
      await http().put(path()).send(policy).expect(401);
      await put(UserRole.ADMIN).send(policy).expect(403);
      await put(otherModerator.toString()).send(policy).expect(403);
      expect(findById(airlineId)?.cancellationPolicy).toBeNull();
    });

    it.each([
      { tiers: [null] },
      { tiers: [{ daysBeforeDeparture: -1, refundPercentage: 10 }] },
      { tiers: [{ daysBeforeDeparture: 1.5, refundPercentage: 10 }] },
      { tiers: [{ daysBeforeDeparture: 0, refundPercentage: 101 }] },
      { tiers: [{ daysBeforeDeparture: 0, refundPercentage: -1 }] },
      {
        tiers: [
          { daysBeforeDeparture: 7, refundPercentage: 10 },
          { daysBeforeDeparture: 7, refundPercentage: 80 },
        ],
      },
    ])('rejects an invalid tier list %j', async (payload) => {
      await put().send(payload).expect(400);
      expect(findById(airlineId)?.cancellationPolicy).toBeNull();
    });
  });
});
