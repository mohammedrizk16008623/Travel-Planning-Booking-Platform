import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import {
  Notification,
  NotificationSchema,
} from './schemas/notification.schema';

/**
 * Notifications controller + service against a real (in-memory) MongoDB,
 * so the unique index, ownership filters and paging are really exercised.
 * The shared login guard is replaced by one that reads an `x-test-user`
 * header; the real guard is tested in the auth module.
 */
class TestLoginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.headers['x-test-user'];
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('Authentication required');
    }
    request.user = { userId, sessionId: 'test-session' };
    return true;
  }
}

describe('Notifications (controller + service + MongoDB)', () => {
  let mongo: MongoMemoryServer;
  let app: INestApplication<App>;
  let service: NotificationsService;
  let model: Model<Notification>;

  const alice = new Types.ObjectId().toString();
  const bob = new Types.ObjectId().toString();

  const sample = (n = 1) => ({
    type: 'blog_comment',
    title: `Title ${n}`,
    message: `Message ${n}`,
    data: { postId: `post-${n}` },
  });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: Notification.name, schema: NotificationSchema },
        ]),
      ],
      controllers: [NotificationsController],
      providers: [NotificationsService],
    })
      .overrideGuard(JwtAuthGuard)
      .useClass(TestLoginGuard)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    await app.init();
    service = moduleRef.get(NotificationsService);
    model = moduleRef.get(getModelToken(Notification.name));
    await model.syncIndexes();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await model.deleteMany({});
  });

  const http = () => request(app.getHttpServer());

  describe('notify()', () => {
    it('stores an unread notification for the user', async () => {
      await service.notify(alice, sample());

      const stored = await model.find({}).lean().exec();
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({
        type: 'blog_comment',
        title: 'Title 1',
        message: 'Message 1',
        data: { postId: 'post-1' },
        readAt: null,
      });
      expect(stored[0].userId.toString()).toBe(alice);
    });

    it('with a dedupeKey, stores one notification even for parallel calls', async () => {
      await Promise.all(
        Array.from({ length: 5 }, () =>
          service.notify(alice, sample(), { dedupeKey: 'like:p1:bob' }),
        ),
      );
      await service.notify(alice, sample(), { dedupeKey: 'like:p1:bob' });

      expect(
        await model.countDocuments({ userId: new Types.ObjectId(alice) }),
      ).toBe(1);
    });

    it('the same dedupeKey for different users gives one each', async () => {
      await service.notify(alice, sample(), { dedupeKey: 'k' });
      await service.notify(bob, sample(), { dedupeKey: 'k' });
      expect(await model.countDocuments({})).toBe(2);
    });

    it('without a dedupeKey, every call is stored', async () => {
      await service.notify(alice, sample());
      await service.notify(alice, sample());
      expect(
        await model.countDocuments({ userId: new Types.ObjectId(alice) }),
      ).toBe(2);
    });

    it('rejects an empty title (schema validation)', async () => {
      await expect(
        service.notify(alice, { ...sample(), title: '' }),
      ).rejects.toThrow();
    });
  });

  describe('GET /api/notifications', () => {
    it('requires login (401)', async () => {
      await http().get('/api/notifications').expect(401);
    });

    it('lists only my notifications, newest first, with the unread count', async () => {
      for (let n = 1; n <= 3; n++) {
        await service.notify(alice, sample(n));
      }
      await service.notify(bob, sample(99));

      const response = await http()
        .get('/api/notifications')
        .set('x-test-user', alice)
        .expect(200);

      expect(response.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 3,
        totalPages: 1,
        unreadCount: 3,
      });
      const body = response.body as {
        items: { title: string; read: boolean; dedupeKey?: string }[];
      };
      expect(body.items.map((item) => item.title)).toEqual([
        'Title 3',
        'Title 2',
        'Title 1',
      ]);
      expect(body.items[0]).toMatchObject({ read: false, readAt: null });
      expect(body.items[0]).not.toHaveProperty('dedupeKey');
      expect(body.items[0]).not.toHaveProperty('userId');
    });

    it('pages by 10', async () => {
      for (let n = 1; n <= 12; n++) {
        await service.notify(alice, sample(n));
      }
      const response = await http()
        .get('/api/notifications?page=2')
        .set('x-test-user', alice)
        .expect(200);
      expect(response.body).toMatchObject({
        page: 2,
        total: 12,
        totalPages: 2,
      });
      expect((response.body as { items: unknown[] }).items).toHaveLength(2);
    });

    it('?unread=true shows only unread ones', async () => {
      await service.notify(alice, sample(1));
      await service.notify(alice, sample(2));
      const first = await model.findOne({ title: 'Title 1' }).exec();
      await service.markRead(alice, first!._id.toString());

      const response = await http()
        .get('/api/notifications?unread=true')
        .set('x-test-user', alice)
        .expect(200);
      expect(response.body).toMatchObject({ total: 1, unreadCount: 1 });
    });

    it.each(['page=0', 'page=abc', 'unread=maybe', 'extra=1'])(
      'rejects an invalid query (400): %s',
      async (query) => {
        await http()
          .get(`/api/notifications?${query}`)
          .set('x-test-user', alice)
          .expect(400);
      },
    );
  });

  describe('GET /api/notifications/unread-count', () => {
    it('counts my unread notifications', async () => {
      await service.notify(alice, sample(1));
      await service.notify(alice, sample(2));
      await service.notify(bob, sample(3));

      await http()
        .get('/api/notifications/unread-count')
        .set('x-test-user', alice)
        .expect(200, { unreadCount: 2 });
    });
  });

  describe('PATCH /api/notifications/:id/read', () => {
    it('marks my notification as read, keeping the first read time', async () => {
      await service.notify(alice, sample());
      const stored = await model.findOne({}).exec();
      const id = stored!._id.toString();

      const first = await http()
        .patch(`/api/notifications/${id}/read`)
        .set('x-test-user', alice)
        .expect(200);
      expect(first.body).toMatchObject({ id, read: true });

      const second = await http()
        .patch(`/api/notifications/${id}/read`)
        .set('x-test-user', alice)
        .expect(200);
      expect((second.body as { readAt: string }).readAt).toBe(
        (first.body as { readAt: string }).readAt,
      );
    });

    it("cannot touch someone else's notification (404)", async () => {
      await service.notify(alice, sample());
      const stored = await model.findOne({}).exec();

      await http()
        .patch(`/api/notifications/${stored!._id.toString()}/read`)
        .set('x-test-user', bob)
        .expect(404);
      expect((await model.findOne({}).lean().exec())!.readAt).toBeNull();
    });

    it('rejects a malformed id (400)', async () => {
      await http()
        .patch('/api/notifications/not-an-id/read')
        .set('x-test-user', alice)
        .expect(400);
    });
  });

  describe('PATCH /api/notifications/read-all', () => {
    it('marks all of mine as read and leaves others alone', async () => {
      await service.notify(alice, sample(1));
      await service.notify(alice, sample(2));
      await service.notify(bob, sample(3));

      await http()
        .patch('/api/notifications/read-all')
        .set('x-test-user', alice)
        .expect(200, { updated: 2 });
      expect(
        await model.countDocuments({
          userId: new Types.ObjectId(bob),
          readAt: null,
        }),
      ).toBe(1);
      await http()
        .patch('/api/notifications/read-all')
        .set('x-test-user', alice)
        .expect(200, { updated: 0 });
    });
  });

  describe('DELETE /api/notifications/:id', () => {
    it("deletes my notification; someone else's is 404", async () => {
      await service.notify(alice, sample());
      const id = (await model.findOne({}).exec())!._id.toString();

      await http()
        .delete(`/api/notifications/${id}`)
        .set('x-test-user', bob)
        .expect(404);
      await http()
        .delete(`/api/notifications/${id}`)
        .set('x-test-user', alice)
        .expect(204);
      expect(await model.countDocuments({})).toBe(0);
      await http()
        .delete(`/api/notifications/${id}`)
        .set('x-test-user', alice)
        .expect(404);
    });
  });
});
