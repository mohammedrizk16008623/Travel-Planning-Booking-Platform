import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { mongo, Mongoose } from 'mongoose';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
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

describe('POST /api/airlines', () => {
  let app: INestApplication<App>;
  let uploads: string;
  const AirlineModel = new Mongoose().model(Airline.name, AirlineSchema);
  const storedAirlines = new Map<string, AirlineDocument>();
  const airlineModel = {
    init: jest.fn(),
    create: async (profile: Partial<Airline>) => {
      const airline = new AirlineModel(profile);
      await airline.validate();
      if (storedAirlines.has(airline.code)) {
        throw new mongo.MongoServerError({
          code: 11000,
          errmsg: 'Duplicate airline code',
        });
      }
      storedAirlines.set(airline.code, airline);
      return airline;
    },
  };

  beforeAll(async () => {
    uploads = await mkdtemp(join(tmpdir(), 'travel-airline-logos-'));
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
            getAuthenticatedUser: (userId: string) => ({ role: userId }),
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
});
