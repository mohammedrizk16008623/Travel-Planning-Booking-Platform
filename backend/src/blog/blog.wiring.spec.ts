import {
  Global,
  INestApplication,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import {
  Itinerary,
  ItinerarySchema,
} from '../itineraries/schemas/itinerary.schema';
import { BlogModule } from './blog.module';

/**
 * Boots the REAL BlogModule on a connection that is never opened, next to a
 * second registration of the Itinerary model (the itineraries module
 * registers it too, so both must share it). Proves that the dependency
 * injection resolves, that every route of the assignment exists, and that
 * guards and validation run before any database access.
 *
 * The whole ItinerariesModule is not loaded: it now pulls in the flights and
 * airlines modules, whose startup waits for the database, so it would never
 * start on an unopened connection.
 */
@Global()
@Module({
  providers: [
    {
      provide: getConnectionToken(),
      useFactory: () => mongoose.createConnection(),
    },
  ],
  exports: [getConnectionToken()],
})
class UnopenedConnectionModule {}

describe('BlogModule wiring (routes, guards, validation)', () => {
  let app: INestApplication<App>;
  const id = new mongoose.Types.ObjectId().toString();

  beforeAll(async () => {
    process.env.JWT_SECRET = 'wiring-test-secret';
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        UnopenedConnectionModule,
        MongooseModule.forFeature([
          { name: Itinerary.name, schema: ItinerarySchema },
        ]),
        BlogModule,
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
  });

  afterAll(async () => {
    await app.close();
  });

  // Every write route of the assignment: 401 without the login cookie,
  // which proves the route exists AND is protected.
  it.each([
    ['post', '/api/posts'],
    ['get', '/api/posts/mine'],
    ['patch', `/api/posts/${id}`],
    ['delete', `/api/posts/${id}`],
    ['post', `/api/posts/${id}/comments`],
    ['patch', `/api/comments/${id}`],
    ['delete', `/api/comments/${id}`],
    ['post', `/api/posts/${id}/like`],
    ['delete', `/api/posts/${id}/like`],
    ['post', `/api/posts/${id}/images`],
    ['delete', `/api/posts/${id}/images/${id}`],
    ['patch', `/api/posts/${id}/itinerary`],
  ] as const)('%s %s requires login (401)', async (method, path) => {
    const response = await request(app.getHttpServer())[method](path);
    expect(response.status).toBe(401);
  });

  it('"mine" is matched before ":id" (not read as an invalid id)', async () => {
    const response = await request(app.getHttpServer()).get('/api/posts/mine');
    expect(response.status).toBe(401);
    expect(response.body).not.toMatchObject({ message: 'Invalid id format' });
  });

  it.each([`/api/posts/not-an-id`, `/api/authors/not-an-id`])(
    'rejects a malformed id with 400: %s',
    async (path) => {
      const response = await request(app.getHttpServer()).get(path);
      expect(response.status).toBe(400);
    },
  );

  it.each([
    ['/api/posts?page=0', 'page below 1'],
    ['/api/posts?sort=random', 'unknown sort'],
    ['/api/posts?unknown=1', 'unknown query field'],
    [`/api/tags/${'x'.repeat(31)}/posts`, 'tag over 30 characters'],
  ])('rejects %s (%s) with 400', async (path) => {
    const response = await request(app.getHttpServer()).get(path);
    expect(response.status).toBe(400);
  });

  it('never serves a file name that is not server-generated', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/post-images/..%2F..%2Fpackage.json',
    );
    expect(response.status).toBe(404);
  });
});
