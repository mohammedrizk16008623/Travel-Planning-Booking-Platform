import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ItinerariesController } from './itineraries.controller';
import { ItinerariesService } from './itineraries.service';

/**
 * HTTP-level checks for routing, the auth cookie, role guard and validation.
 * The service is mocked; its logic is covered in itineraries.service.spec.ts.
 */
describe('ItinerariesController (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const userId = new Types.ObjectId().toString();
  let accountStatus = UserStatus.ACTIVE;
  let accountRole = UserRole.USER;

  const service = {
    create: jest.fn(() => ({ id: 'created' })),
    findMine: jest.fn(() => ({ items: [] })),
    findOneOwned: jest.fn(() => ({ id: 'one' })),
    update: jest.fn(() => ({ id: 'updated' })),
    remove: jest.fn(() => undefined),
  };

  const userModel = {
    findById: jest.fn(() => ({
      select: () => ({
        lean: () => ({
          exec: () =>
            Promise.resolve({
              _id: new Types.ObjectId(userId),
              name: 'Yassin',
              role: accountRole,
              status: accountStatus,
              activeSessionId: 'test-session-id',
            }),
        }),
      }),
    })),

    updateOne: jest.fn(() =>
      Promise.resolve({
        acknowledged: true,
        matchedCount: 1,
        modifiedCount: 1,
      }),
    ),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ItinerariesController],
      providers: [
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ItinerariesService, useValue: service },
        { provide: `${User.name}Model`, useValue: userModel },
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
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    accountStatus = UserStatus.ACTIVE;
    accountRole = UserRole.USER;
  });

  const authCookie = () =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'y@x.com',
      role: 'user',
      type: 'access',
      sid: 'test-session-id',
    })}`;

  const validBody = {
    title: '  Egypt trip  ',
    countries: ['eg'],
    startDate: '2026-12-01',
  };

  it('rejects requests without the auth cookie (401)', async () => {
    await request(app.getHttpServer()).get('/api/itineraries').expect(401);
    expect(service.findMine).not.toHaveBeenCalled();
  });

  it('rejects a tampered token (401)', async () => {
    await request(app.getHttpServer())
      .get('/api/itineraries')
      .set('Cookie', `${authCookie()}x`)
      .expect(401);
  });

  it('rejects suspended accounts even with a valid token (403)', async () => {
    accountStatus = UserStatus.SUSPENDED;
    const res = await request(app.getHttpServer())
      .get('/api/itineraries')
      .set('Cookie', authCookie())
      .expect(403);
    expect((res.body as { message: string }).message).toBe('Account suspended');
  });

  it('rejects admins and moderators (403)', async () => {
    accountRole = UserRole.ADMIN;
    await request(app.getHttpServer())
      .get('/api/itineraries')
      .set('Cookie', authCookie())
      .expect(403);
  });

  it('creates with trimmed title and upper-cased country codes (201)', async () => {
    await request(app.getHttpServer())
      .post('/api/itineraries')
      .set('Cookie', authCookie())
      .send(validBody)
      .expect(201);

    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId, role: UserRole.USER }),
      { title: 'Egypt trip', countries: ['EG'], startDate: '2026-12-01' },
    );
  });

  it.each([
    ['empty title', { title: '   ' }],
    ['title over 100 chars', { title: 'a'.repeat(101) }],
    ['no countries', { countries: [] }],
    ['repeated countries', { countries: ['EG', 'eg'] }],
    ['bad date format', { startDate: '01/12/2026' }],
    ['impossible date', { startDate: '2026-02-30' }],
    ['ownerId in body', { ownerId: new Types.ObjectId().toString() }],
    ['visibility on create', { visibility: 'public' }],
  ])('rejects %s (400)', async (_label, override) => {
    await request(app.getHttpServer())
      .post('/api/itineraries')
      .set('Cookie', authCookie())
      .send({ ...validBody, ...override })
      .expect(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('parses the page query and rejects invalid pages', async () => {
    await request(app.getHttpServer())
      .get('/api/itineraries?page=2&visibility=public')
      .set('Cookie', authCookie())
      .expect(200);
    expect(service.findMine).toHaveBeenCalledWith(expect.anything(), {
      page: 2,
      visibility: 'public',
    });

    await request(app.getHttpServer())
      .get('/api/itineraries?page=0')
      .set('Cookie', authCookie())
      .expect(400);
  });

  it('rejects malformed ids before reaching the service (400)', async () => {
    await request(app.getHttpServer())
      .get('/api/itineraries/not-an-id')
      .set('Cookie', authCookie())
      .expect(400);
    expect(service.findOneOwned).not.toHaveBeenCalled();
  });

  it('accepts a visibility change on PATCH (ITN-20)', async () => {
    const id = new Types.ObjectId().toString();
    await request(app.getHttpServer())
      .patch(`/api/itineraries/${id}`)
      .set('Cookie', authCookie())
      .send({ visibility: 'public' })
      .expect(200);
    expect(service.update).toHaveBeenCalledWith(expect.anything(), id, {
      visibility: 'public',
    });
  });

  it.each(['title', 'countries', 'startDate', 'visibility'])(
    'rejects an explicit null %s on PATCH (400)',
    async (field) => {
      await request(app.getHttpServer())
        .patch(`/api/itineraries/${new Types.ObjectId().toString()}`)
        .set('Cookie', authCookie())
        .send({ [field]: null })
        .expect(400);
      expect(service.update).not.toHaveBeenCalled();
    },
  );

  it('still allows omitting fields on PATCH (partial update)', async () => {
    const id = new Types.ObjectId().toString();
    await request(app.getHttpServer())
      .patch(`/api/itineraries/${id}`)
      .set('Cookie', authCookie())
      .send({ title: 'Only the title' })
      .expect(200);
    expect(service.update).toHaveBeenCalledWith(expect.anything(), id, {
      title: 'Only the title',
    });
  });

  it('returns 204 on delete', async () => {
    await request(app.getHttpServer())
      .delete(`/api/itineraries/${new Types.ObjectId().toString()}`)
      .set('Cookie', authCookie())
      .expect(204);
  });
});
