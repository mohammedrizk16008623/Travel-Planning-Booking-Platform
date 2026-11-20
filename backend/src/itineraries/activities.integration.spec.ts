import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ActivitiesController, MAX_IMAGE_BYTES } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityImageAccessService } from './activity-image-access.service';
import { ActivityImagesController } from './activity-images.controller';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import {
  Activity,
  ActivityDocument,
  ActivitySchema,
} from './schemas/activity.schema';
import {
  Itinerary,
  ItineraryDocument,
  ItinerarySchema,
} from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { ReferenceDataService } from './reference-data.service';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { ImageStorageService } from './storage/image-storage.service';
import { fakeConnection } from './testing/fake-transaction';
import { GIF_HEADER, pngOfSize } from './testing/image-fixtures';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/**
 * Activities over real HTTP: guards, ValidationPipe, the REAL Multer upload
 * limits, the real services and the real image storage writing to a
 * temporary folder. Only database calls are faked.
 */
const TestItinerary = model<Itinerary>(
  'ActivitiesHttpItinerary',
  ItinerarySchema,
);
const TestActivity = model<Activity>('ActivitiesHttpActivity', ActivitySchema);

interface ActivityBody {
  name: string;
  time: string | null;
  cost: { amount: number; currency: string } | null;
}

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('Activities (HTTP, real uploads)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let uploadsDir: string;
  let itinerary: ItineraryDocument;
  let activity: ActivityDocument;
  const userId = new Types.ObjectId().toString();

  const activityModel = {
    create: jest.fn(),
    find: jest.fn(() => mockQuery([])),
    findOne: jest.fn(),
    findOneAndDelete: jest.fn(),
    updateOne: jest.fn(),
    exists: jest.fn(),
  };
  const itineraryModel = {
    findOne: jest.fn(),
    findById: jest.fn(),
    updateOne: jest.fn(),
  };
  const countryModel = {
    distinct: jest.fn(() => mockQuery(['EGP', 'EUR', 'USD'])),
  };
  const otherUserId = new Types.ObjectId().toString();
  const adminId = new Types.ObjectId().toString();
  const accounts: Record<string, { role: UserRole; status?: UserStatus }> = {
    [userId]: { role: UserRole.USER },
    [otherUserId]: { role: UserRole.USER },
    [adminId]: { role: UserRole.ADMIN },
  };
  const userModel = {
    findById: jest.fn((id: string) =>
      mockQuery(
        accounts[id]
          ? {
              _id: new Types.ObjectId(id),
              name: 'Y',
              role: accounts[id].role,
              status: accounts[id].status ?? UserStatus.ACTIVE,
              activeSessionId: 'test-session-id',
            }
          : null,
      ),
    ),

    updateOne: jest.fn(() =>
      Promise.resolve({
        acknowledged: true,
        matchedCount: 1,
        modifiedCount: 1,
      }),
    ),
  };

  beforeAll(async () => {
    uploadsDir = mkdtempSync(join(tmpdir(), 'itn-http-uploads-'));
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ActivitiesController, ActivityImagesController],
      providers: [
        ActivitiesService,
        ItinerariesService,
        ItineraryCascadeService,
        ReferenceDataService,
        ImageStorageService,
        ActivityImageAccessService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ConfigService, useValue: { get: () => uploadsDir } },
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: `${Activity.name}Model`, useValue: activityModel },
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: {} },
        {
          provide: `${BudgetEntry.name}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        {
          provide: `${TransportCost.name}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        { provide: getConnectionToken(), useValue: fakeConnection() },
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
    rmSync(uploadsDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    rmSync(join(uploadsDir, 'activities'), { recursive: true, force: true });

    itinerary = TestItinerary.hydrate({
      _id: new Types.ObjectId(),
      __v: 0,
      ownerId: new Types.ObjectId(userId),
      title: 'Trip',
      countries: ['EG'],
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      visibility: 'private',
      isHidden: false,
      days: [{ _id: new Types.ObjectId(), cityId: 'cairo', notes: '' }],
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    activity = TestActivity.hydrate({
      _id: new Types.ObjectId(),
      __v: 0,
      ownerId: new Types.ObjectId(userId),
      itineraryId: itinerary._id,
      dayId: itinerary.days[0]._id,
      name: 'Museum',
      description: '',
      time: '10:00',
      cost: { amount: 100, currency: 'EGP' },
      images: [],
    });
    jest.spyOn(activity, 'save').mockResolvedValue(activity);

    itineraryModel.findOne.mockReturnValue(mockQuery(itinerary));
    itineraryModel.findById.mockImplementation(() => mockQuery(itinerary));
    itineraryModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));
    activityModel.findOne.mockReturnValue(mockQuery(activity));
    activityModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));
    activityModel.create.mockImplementation((docs: Record<string, unknown>[]) =>
      Promise.resolve(
        docs.map((d) =>
          TestActivity.hydrate({ _id: new Types.ObjectId(), images: [], ...d }),
        ),
      ),
    );
  });

  const cookieFor = (sub: string) =>
    `access_token=${jwt.sign({
      sub,
      email: 'x@x.com',
      role: accounts[sub]?.role ?? 'user',
      type: 'access',
      sid: 'test-session-id',
    })}`;
  const cookie = () => cookieFor(userId);
  const http = () => request(app.getHttpServer());
  const createUrl = () =>
    `/api/itineraries/${itinerary._id.toString()}/days/${itinerary.days[0]._id.toString()}/activities`;
  const activityUrl = () => `/api/activities/${activity._id.toString()}`;
  const storedFiles = () => {
    try {
      return readdirSync(join(uploadsDir, 'activities'));
    } catch {
      return [];
    }
  };

  describe('POST .../days/:dayId/activities (ITN-10)', () => {
    it('creates an activity (201) with normalised input', async () => {
      const res = await http()
        .post(createUrl())
        .set('Cookie', cookie())
        .send({
          name: '  Museum ',
          time: '09:05',
          cost: { amount: 12.5, currency: 'egp' },
        })
        .expect(201);

      expect(res.body).toMatchObject({
        name: 'Museum',
        time: '09:05',
        cost: { amount: 12.5, currency: 'EGP' },
      });
    });

    it.each([
      ['missing name', {}],
      ['null name', { name: null }],
      ['blank name', { name: '   ' }],
      ['name over 100 chars', { name: 'a'.repeat(101) }],
      [
        'description over 2000 chars',
        { name: 'a', description: 'd'.repeat(2001) },
      ],
      ['time 25:00', { name: 'a', time: '25:00' }],
      ['time 9:5', { name: 'a', time: '9:5' }],
      ['time with seconds', { name: 'a', time: '14:30:00' }],
      ['null time on create', { name: 'a', time: null }],
      ['negative cost', { name: 'a', cost: { amount: -1, currency: 'EGP' } }],
      [
        'cost as a string',
        { name: 'a', cost: { amount: '10', currency: 'EGP' } },
      ],
      [
        'cost with 3 decimals',
        { name: 'a', cost: { amount: 1.234, currency: 'EGP' } },
      ],
      [
        'cost as an array',
        { name: 'a', cost: [{ amount: 1, currency: 'EGP' }] },
      ],
      ['cost without currency', { name: 'a', cost: { amount: 1 } }],
      ['null cost on create', { name: 'a', cost: null }],
      ['unknown field', { name: 'a', ownerId: userId }],
    ])('rejects %s with 400', async (_label, body) => {
      await http()
        .post(createUrl())
        .set('Cookie', cookie())
        .send(body)
        .expect(400);
      expect(activityModel.create).not.toHaveBeenCalled();
    });

    it('rejects an unsupported currency with 400', async () => {
      await http()
        .post(createUrl())
        .set('Cookie', cookie())
        .send({ name: 'a', cost: { amount: 1, currency: 'XYZ' } })
        .expect(400);
    });

    it('requires login (401)', async () => {
      await http().post(createUrl()).send({ name: 'a' }).expect(401);
    });
  });

  describe('PATCH /api/activities/:id (ITN-10)', () => {
    it('null time and null cost remove them (200)', async () => {
      const res = await http()
        .patch(activityUrl())
        .set('Cookie', cookie())
        .send({ time: null, cost: null })
        .expect(200);

      const body = res.body as ActivityBody;
      expect(body).toMatchObject({ name: 'Museum', time: null, cost: null });
    });

    it.each([
      ['empty body', {}],
      ['null name', { name: null }],
      ['null description', { description: null }],
      ['invalid time', { time: '7pm' }],
      ['invalid cost', { cost: { amount: -5, currency: 'EGP' } }],
    ])('rejects %s with 400', async (_label, body) => {
      await http()
        .patch(activityUrl())
        .set('Cookie', cookie())
        .send(body)
        .expect(400);
    });

    it('rejects a malformed id with 400', async () => {
      await http()
        .patch('/api/activities/nope')
        .set('Cookie', cookie())
        .send({ name: 'x' })
        .expect(400);
    });
  });

  describe('POST /api/activities/:id/images (ITN-12, GEN-08)', () => {
    const upload = () =>
      http().post(`${activityUrl()}/images`).set('Cookie', cookie());

    it('accepts a PNG of exactly 5 MB (201) and stores it under a random name', async () => {
      await upload()
        .attach('image', pngOfSize(MAX_IMAGE_BYTES), 'holiday.png')
        .expect(201);

      const files = storedFiles();
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(/^[0-9a-f-]{36}\.png$/);
      expect(files[0]).not.toContain('holiday');
    });

    it('rejects 5 MB + 1 byte with 413 and stores nothing', async () => {
      await upload()
        .attach('image', pngOfSize(MAX_IMAGE_BYTES + 1), 'big.png')
        .expect(413);
      expect(storedFiles()).toEqual([]);
    });

    it('rejects a GIF renamed to .png with 400 and stores nothing', async () => {
      await upload()
        .attach('image', Buffer.concat([GIF_HEADER, Buffer.alloc(100)]), {
          filename: 'fake.png',
          contentType: 'image/png',
        })
        .expect(400);
      expect(storedFiles()).toEqual([]);
    });

    it('rejects a file in the wrong form field with 400', async () => {
      await upload().attach('photo', pngOfSize(100), 'a.png').expect(400);
    });

    it('rejects a request without a file with 400', async () => {
      await upload().field('note', 'no file').expect(400);
    });

    it('rejects two files in one request with 400', async () => {
      await upload()
        .attach('image', pngOfSize(100), 'a.png')
        .attach('image', pngOfSize(100), 'b.png')
        .expect(400);
    });
  });

  describe('GET /api/activity-images/:fileName (GEN-08, ITN-20, GEN-10)', () => {
    let fileName: string;
    const getImage = () =>
      http().get(`/api/activity-images/${fileName}`).buffer(true);

    beforeEach(async () => {
      await http()
        .post(`${activityUrl()}/images`)
        .set('Cookie', cookie())
        .attach('image', pngOfSize(64), 'a.png')
        .expect(201);
      [fileName] = storedFiles();
    });

    const setItinerary = (visibility: string, isHidden = false) => {
      itinerary.set({ visibility, isHidden });
    };

    it('public itinerary: anyone gets the image, never cached', async () => {
      setItinerary('public');

      const res = await getImage().expect(200);

      expect(res.headers['content-type']).toBe('image/png');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      // Not kept by browsers or proxies, so going Private takes effect at once.
      expect(res.headers['cache-control']).toBe('no-store');
      expect((res.body as Buffer).equals(pngOfSize(64))).toBe(true);
    });

    it('made private AFTER the URL was seen: the same URL stops working for others', async () => {
      setItinerary('public');
      await getImage().expect(200);

      setItinerary('private');
      await getImage().expect(404);
      await getImage().set('Cookie', cookieFor(otherUserId)).expect(404);
    });

    it('private itinerary: the owner and an admin still get it', async () => {
      setItinerary('private');
      await getImage().set('Cookie', cookie()).expect(200);
      await getImage().set('Cookie', cookieFor(adminId)).expect(200);
    });

    it('hidden by an admin: guests get 404, the owner still sees it', async () => {
      setItinerary('public', true);
      await getImage().expect(404);
      await getImage().set('Cookie', cookie()).expect(200);
    });

    it("ACC-12: a deactivated owner's public images are no longer served", async () => {
      setItinerary('public');
      accounts[userId].status = UserStatus.DEACTIVATED;
      try {
        await getImage().expect(404);
        await getImage().set('Cookie', cookieFor(otherUserId)).expect(404);
      } finally {
        delete accounts[userId].status;
      }
      await getImage().expect(200);
    });

    it('a tampered login cookie counts as a guest', async () => {
      setItinerary('private');
      await getImage().set('Cookie', `${cookie()}x`).expect(404);
    });

    it('a file on disk that no activity references is never served', async () => {
      setItinerary('public');
      activityModel.findOne.mockReturnValue(mockQuery(null));
      await getImage().expect(404);
    });

    it.each([
      '..%2F..%2Fpackage.json',
      'package.json',
      '00000000-0000-4000-8000-000000000000.png',
    ])('returns 404 for %s', async (name) => {
      await http().get(`/api/activity-images/${name}`).expect(404);
    });
  });
});
