import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { BlogNotificationsService } from '../blog/blog-notifications.service';
import { CommentsService } from '../blog/comments.service';
import { LikesService } from '../blog/likes.service';
import { PostAccessService } from '../blog/post-access.service';
import { PostsService } from '../blog/posts.service';
import {
  PostComment,
  PostCommentSchema,
} from '../blog/schemas/post-comment.schema';
import { PostLike, PostLikeSchema } from '../blog/schemas/post-like.schema';
import { Post, PostSchema } from '../blog/schemas/post.schema';
import { PostImageStorageService } from '../blog/storage/post-image-storage.service';
import { HotelBookingsService } from '../hotel-bookings/hotel-bookings.service';
import {
  DELETED_USER,
  ReviewsService,
} from '../hotel-bookings/reviews.service';
import {
  HotelBooking,
  HotelBookingSchema,
} from '../hotel-bookings/schemas/hotel-booking.schema';
import { Review, ReviewSchema } from '../hotel-bookings/schemas/review.schema';
import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
import { ItineraryCascadeService } from '../itineraries/itinerary-cascade.service';
import { ItineraryModerationService } from '../itineraries/itinerary-moderation.service';
import { ItinerariesService } from '../itineraries/itineraries.service';
import { ReferenceDataModule } from '../itineraries/reference-data.module';
import {
  Activity,
  ActivitySchema,
} from '../itineraries/schemas/activity.schema';
import {
  BudgetEntry,
  BudgetEntrySchema,
} from '../itineraries/schemas/budget-entry.schema';
import {
  ItineraryBooking,
  ItineraryBookingSchema,
} from '../itineraries/schemas/itinerary-booking.schema';
import {
  Itinerary,
  ItinerarySchema,
} from '../itineraries/schemas/itinerary.schema';
import {
  TransportCost,
  TransportCostSchema,
} from '../itineraries/schemas/transport-cost.schema';
import { ImageStorageService } from '../itineraries/storage/image-storage.service';
import {
  User,
  UserRole,
  UserSchema,
  UserStatus,
} from '../users/schemas/user.schema';
import { Airline, AirlineSchema } from '../airlines/schemas/airline.schema';
import { AdminNamesService } from './admin-names.service';
import { AuditLogsService } from './audit-logs.service';
import { ModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';
import { ReportsController } from './reports.controller';
import { AuditLog, AuditLogSchema } from './schemas/audit-log.schema';
import {
  ContentReport,
  ContentReportSchema,
} from './schemas/content-report.schema';

/**
 * GEN-09 (report), GEN-10 (resolve, hide, delete) and GEN-07 (audit log)
 * end to end: HTTP with the real guards, the real moderation service and
 * the REAL hooks of the blog, reviews and itineraries modules, against an
 * in-memory MongoDB replica set (deletes run in transactions). Only image
 * files and notifications are faked.
 */
describe('Reports and moderation (GEN-07, GEN-09, GEN-10, MongoDB)', () => {
  let mongo: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let app: INestApplication<App>;
  let connection: Connection;
  let jwt: JwtService;

  const postFiles = { remove: jest.fn(() => Promise.resolve()) };
  const activityFiles = { remove: jest.fn(() => Promise.resolve()) };
  const blogNotifications = { commentModerated: jest.fn() };

  const adminId = new Types.ObjectId();
  const userId = new Types.ObjectId();
  const authorId = new Types.ObjectId();
  const col = (name: string) => connection.collection(name);

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    moduleRef = await Test.createTestingModule({
      imports: [
        ReferenceDataModule,
        JwtModule.register({ secret: 'test-secret' }),
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: User.name, schema: UserSchema },
          { name: Post.name, schema: PostSchema },
          { name: PostComment.name, schema: PostCommentSchema },
          { name: PostLike.name, schema: PostLikeSchema },
          { name: Review.name, schema: ReviewSchema },
          { name: HotelBooking.name, schema: HotelBookingSchema },
          { name: Hotel.name, schema: HotelSchema },
          { name: Airline.name, schema: AirlineSchema },
          { name: Itinerary.name, schema: ItinerarySchema },
          { name: Activity.name, schema: ActivitySchema },
          { name: BudgetEntry.name, schema: BudgetEntrySchema },
          { name: TransportCost.name, schema: TransportCostSchema },
          { name: ItineraryBooking.name, schema: ItineraryBookingSchema },
          { name: ContentReport.name, schema: ContentReportSchema },
          { name: AuditLog.name, schema: AuditLogSchema },
        ]),
      ],
      controllers: [ModerationController, ReportsController],
      providers: [
        AuthService,
        { provide: AccountActivityService, useValue: { record: jest.fn() } },
        {
          provide: EmailVerificationService,
          useValue: { createChallenge: () => undefined },
        },
        JwtAuthGuard,
        RolesGuard,
        AdminNamesService,
        AuditLogsService,
        ModerationService,
        // Real hooks of the content modules.
        PostsService,
        CommentsService,
        PostAccessService,
        ReviewsService,
        ItineraryModerationService,
        ItinerariesService,
        ItineraryCascadeService,
        // Fakes: files, notifications, and services the hooks never call.
        { provide: PostImageStorageService, useValue: postFiles },
        { provide: ImageStorageService, useValue: activityFiles },
        { provide: BlogNotificationsService, useValue: blogNotifications },
        { provide: LikesService, useValue: {} },
        { provide: HotelBookingsService, useValue: {} },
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
    connection = moduleRef.get(getConnectionToken());
    jwt = moduleRef.get(JwtService);
    // The unique report index (one report per user and item) must exist.
    await Promise.all(
      Object.values(connection.models).map((m) => m.syncIndexes()),
    );
  });

  afterAll(async () => {
    await app.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const names = await connection.db!.listCollections().toArray();
    await Promise.all(names.map(({ name }) => col(name).deleteMany({})));
    for (const [_id, role, status] of [
      [adminId, UserRole.ADMIN, UserStatus.ACTIVE],
      [userId, UserRole.USER, UserStatus.ACTIVE],
      [authorId, UserRole.USER, UserStatus.ACTIVE],
    ] as const) {
      await col('users').insertOne({
        _id,
        name: `${role}-${_id.toString().slice(-4)}`,
        email: `${_id.toString()}@example.com`,
        passwordHash: 'x',
        role,
        status,
        activeSessionId: `sid-${_id.toString()}`,
        refreshTokenHash: 'hash',
        lastSessionActivity: new Date(),
      });
    }
  });

  const cookieFor = async (id: Types.ObjectId, role: UserRole) =>
    `access_token=${await jwt.signAsync({
      sub: id.toString(),
      role,
      type: 'access',
      sid: `sid-${id.toString()}`,
    })}`;
  const asUser = () => cookieFor(userId, UserRole.USER);
  const asAdmin = () => cookieFor(adminId, UserRole.ADMIN);
  const http = () => request(app.getHttpServer());

  // ---- content fixtures -------------------------------------------------

  async function post(extra: Record<string, unknown> = {}) {
    const _id = new Types.ObjectId();
    await col('posts').insertOne({
      _id,
      authorId,
      title: 'Cairo food',
      body: 'Koshary',
      status: 'published',
      isHidden: false,
      commentCount: 0,
      likeCount: 0,
      images: [{ _id: new Types.ObjectId(), fileName: 'post-img.png' }],
      ...extra,
    });
    return _id;
  }

  async function comment(postId: Types.ObjectId, isHidden = false) {
    const _id = new Types.ObjectId();
    await col('postcomments').insertOne({
      _id,
      postId,
      authorId,
      body: 'Nice',
      isHidden,
    });
    if (!isHidden) {
      await col('posts').updateOne(
        { _id: postId },
        { $inc: { commentCount: 1 } },
      );
    }
    return _id;
  }

  async function hotelWithReviews(ratings: number[]) {
    const hotelId = new Types.ObjectId();
    await col('hotels').insertOne({ _id: hotelId, name: 'Nile View' });
    const ids: Types.ObjectId[] = [];
    for (const rating of ratings) {
      const _id = new Types.ObjectId();
      ids.push(_id);
      await col('reviews').insertOne({
        _id,
        bookingId: new Types.ObjectId(),
        hotelId,
        userId: authorId,
        rating,
        isHidden: false,
        createdAt: new Date(),
      });
    }
    return { hotelId, reviewIds: ids };
  }

  async function itinerary(extra: Record<string, unknown> = {}) {
    const _id = new Types.ObjectId();
    const dayId = new Types.ObjectId();
    await col('itineraries').insertOne({
      _id,
      ownerId: authorId,
      title: 'Egypt',
      countries: ['EG'],
      startDate: new Date('2027-02-01T00:00:00.000Z'),
      visibility: 'public',
      isHidden: false,
      days: [{ _id: dayId, cityId: 'cairo' }],
      ...extra,
    });
    await col('activities').insertOne({
      itineraryId: _id,
      dayId,
      name: 'Pyramids',
      images: [{ _id: new Types.ObjectId(), fileName: 'act-img.png' }],
    });
    await col('budget_entries').insertOne({ itineraryId: _id, dayId });
    return _id;
  }

  const report = async (contentType: string, contentId: Types.ObjectId) =>
    http()
      .post('/api/reports')
      .set('Cookie', await asUser())
      .send({ contentType, contentId: contentId.toString(), reason: ' Spam ' });

  const openReport = async (contentType: string, contentId: Types.ObjectId) => {
    const res = await report(contentType, contentId);
    expect(res.status).toBe(201);
    return (res.body as { report: { id: string } }).report.id;
  };

  const resolve = async (reportId: string, resolution: string) =>
    http()
      .patch(`/api/admin/reports/${reportId}`)
      .set('Cookie', await asAdmin())
      .send({ resolution });

  const audit = (action: string) => col('audit_logs').findOne({ action });

  const expectStatus = (res: request.Response, status: number) => {
    expect({ status: res.status, body: res.body as unknown }).toMatchObject({
      status,
    });
    return res;
  };

  // ---- GEN-09 ------------------------------------------------------------

  describe('POST /api/reports (GEN-09)', () => {
    it('reports a published post with a trimmed reason', async () => {
      const postId = await post();

      const res = await report('post', postId).then((r) =>
        expectStatus(r, 201),
      );

      expect(res.body).toMatchObject({
        report: { contentType: 'post', reason: 'Spam', status: 'open' },
      });
      expect(await col('contentreports').findOne({})).toMatchObject({
        reporterId: userId,
        contentId: postId,
      });
    });

    it('at most once per item (409), even for two requests at once', async () => {
      const postId = await post();

      const statuses = (
        await Promise.all([report('post', postId), report('post', postId)])
      ).map((r) => r.status);

      expect(statuses.sort()).toEqual([201, 409]);
      expect((await report('post', postId)).status).toBe(409);
      expect(await col('contentreports').countDocuments()).toBe(1);
    });

    it.each([
      ['a draft post', () => post({ status: 'draft' }), 'post'],
      ['a hidden post', () => post({ isHidden: true }), 'post'],
      ['a missing post', () => Promise.resolve(new Types.ObjectId()), 'post'],
      [
        'a private itinerary',
        () => itinerary({ visibility: 'private' }),
        'itinerary',
      ],
      ['a hidden itinerary', () => itinerary({ isHidden: true }), 'itinerary'],
    ])('content the user cannot see is 404: %s', async (_l, make, type) => {
      await report(type, await make()).then((r) => expectStatus(r, 404));
    });

    it('a hidden comment, or a comment on a hidden post, is 404', async () => {
      const visiblePost = await post();
      const hiddenComment = await comment(visiblePost, true);
      const onHiddenPost = await comment(await post({ isHidden: true }));

      await report('comment', hiddenComment).then((r) => expectStatus(r, 404));
      await report('comment', onHiddenPost).then((r) => expectStatus(r, 404));
      await report('comment', await comment(visiblePost)).then((r) =>
        expectStatus(r, 201),
      );
    });

    it('reviews and public itineraries can be reported', async () => {
      const { reviewIds } = await hotelWithReviews([5]);
      await report('review', reviewIds[0]).then((r) => expectStatus(r, 201));
      await report('itinerary', await itinerary()).then((r) =>
        expectStatus(r, 201),
      );
    });

    it.each([
      ['an empty reason', { reason: '   ' }],
      ['a reason over 1000 characters', { reason: 'a'.repeat(1001) }],
      ['an unknown type', { contentType: 'user' }],
      ['a malformed id', { contentId: 'abc' }],
      ['an extra field', { status: 'dismissed' }],
    ])('rejects %s with 400', async (_l, change) => {
      const postId = await post();
      await http()
        .post('/api/reports')
        .set('Cookie', await asUser())
        .send({
          contentType: 'post',
          contentId: postId.toString(),
          reason: 'Spam',
          ...change,
        })
        .expect(400);
    });

    it('requires a registered user (401 guest, 403 admin)', async () => {
      const body = {
        contentType: 'post',
        contentId: (await post()).toString(),
        reason: 'x',
      };
      await http().post('/api/reports').send(body).expect(401);
      await http()
        .post('/api/reports')
        .set('Cookie', await asAdmin())
        .send(body)
        .expect(403);
    });
  });

  // ---- GEN-10 resolving reports -----------------------------------------

  describe('PATCH /api/admin/reports/:id (GEN-10)', () => {
    it('hide: hides the post, closes ALL its open reports, and is audit-logged', async () => {
      const postId = await post();
      const reportId = await openReport('post', postId);
      // A second user's report on the same post.
      await col('contentreports').insertOne({
        reporterId: new Types.ObjectId(),
        contentType: 'post',
        contentId: postId,
        reason: 'Rude',
        status: 'open',
      });

      await resolve(reportId, 'hide').then((r) => expectStatus(r, 200));

      expect((await col('posts').findOne({ _id: postId }))!.isHidden).toBe(
        true,
      );
      expect(
        await col('contentreports').countDocuments({ status: 'hidden' }),
      ).toBe(2);
      expect(await audit('CONTENT_HIDDEN')).toMatchObject({
        adminId,
        targetType: 'post',
        targetId: postId.toString(),
        details: { reportId },
      });
    });

    it('dismiss: the content stays as it is', async () => {
      const postId = await post();
      const reportId = await openReport('post', postId);

      await resolve(reportId, 'dismiss').then((r) => expectStatus(r, 200));

      expect((await col('posts').findOne({ _id: postId }))!.isHidden).toBe(
        false,
      );
      expect(await col('contentreports').findOne({})).toMatchObject({
        status: 'dismissed',
        resolvedBy: adminId,
      });
      expect(await audit('REPORT_DISMISSED')).not.toBeNull();
    });

    it("delete a comment: gone, and the post's comment count drops", async () => {
      const postId = await post();
      const commentId = await comment(postId);
      const reportId = await openReport('comment', commentId);

      await resolve(reportId, 'delete').then((r) => expectStatus(r, 200));

      expect(await col('postcomments').countDocuments()).toBe(0);
      expect((await col('posts').findOne({ _id: postId }))!.commentCount).toBe(
        0,
      );
      expect(await audit('CONTENT_DELETED')).not.toBeNull();
    });

    it('hide a review: the hotel rating leaves it out; delete: recalculated again', async () => {
      const { hotelId, reviewIds } = await hotelWithReviews([1, 5, 3]);
      const hideId = await openReport('review', reviewIds[0]);

      await resolve(hideId, 'hide').then((r) => expectStatus(r, 200));
      expect(await col('hotels').findOne({ _id: hotelId })).toMatchObject({
        averageRating: 4,
        ratingsCount: 2,
      });

      const deleteId = await openReport('review', reviewIds[1]);
      await resolve(deleteId, 'delete').then((r) => expectStatus(r, 200));
      expect(await col('hotels').findOne({ _id: hotelId })).toMatchObject({
        averageRating: 3,
        ratingsCount: 1,
      });
    });

    it('delete an itinerary: everything attached goes, image files after commit', async () => {
      const itineraryId = await itinerary();
      const reportId = await openReport('itinerary', itineraryId);

      await resolve(reportId, 'delete').then((r) => expectStatus(r, 200));

      expect(await col('itineraries').countDocuments()).toBe(0);
      expect(await col('activities').countDocuments()).toBe(0);
      expect(await col('budget_entries').countDocuments()).toBe(0);
      expect(activityFiles.remove).toHaveBeenCalledWith(['act-img.png']);
    });

    it('a resolved report cannot be resolved again (409); a missing one is 404', async () => {
      const reportId = await openReport('post', await post());
      await resolve(reportId, 'dismiss').then((r) => expectStatus(r, 200));

      await resolve(reportId, 'hide').then((r) => expectStatus(r, 409));
      await resolve(new Types.ObjectId().toString(), 'hide').then((r) =>
        expectStatus(r, 404),
      );
    });

    it('two admins resolving at once: one wins, the other gets 409', async () => {
      const postId = await post();
      const reportId = await openReport('post', postId);

      const statuses = (
        await Promise.all([
          resolve(reportId, 'dismiss'),
          resolve(reportId, 'hide'),
        ])
      ).map((r) => r.status);

      expect(statuses.sort()).toEqual([200, 409]);
      const final = (await col('contentreports').findOne({}))!;
      // The report and the content agree.
      expect((await col('posts').findOne({ _id: postId }))!.isHidden).toBe(
        final.status === 'hidden',
      );
    });

    it('hiding content that was deleted meanwhile: 404 and the report stays open', async () => {
      const postId = await post();
      const reportId = await openReport('post', postId);
      await col('posts').deleteOne({ _id: postId });

      await resolve(reportId, 'hide').then((r) => expectStatus(r, 404));
      expect((await col('contentreports').findOne({}))!.status).toBe('open');
    });

    it('deleting content that is already gone still resolves the report', async () => {
      const postId = await post();
      const reportId = await openReport('post', postId);
      await col('posts').deleteOne({ _id: postId });

      await resolve(reportId, 'delete').then((r) => expectStatus(r, 200));
      expect((await col('contentreports').findOne({}))!.status).toBe('deleted');
    });

    it.each([
      ['an unknown resolution', { resolution: 'ban' }],
      ['no resolution', {}],
    ])('rejects %s with 400', async (_l, body) => {
      const reportId = await openReport('post', await post());
      await http()
        .patch(`/api/admin/reports/${reportId}`)
        .set('Cookie', await asAdmin())
        .send(body)
        .expect(400);
    });

    it('only admins (403 for a user)', async () => {
      const reportId = await openReport('post', await post());
      await http()
        .patch(`/api/admin/reports/${reportId}`)
        .set('Cookie', await asUser())
        .send({ resolution: 'hide' })
        .expect(403);
    });
  });

  // ---- GEN-10 direct moderation -----------------------------------------

  describe('direct hide and delete (GEN-10)', () => {
    it('lets admins read a hidden review and itinerary through the moderation API', async () => {
      const {
        reviewIds: [review],
      } = await hotelWithReviews([4]);
      const plan = await itinerary({ isHidden: true });
      await http()
        .patch(`/api/admin/content/review/${review.toString()}/hide`)
        .set('Cookie', await asAdmin())
        .expect(200);
      for (const [type, id] of [
        ['review', review.toString()],
        ['itinerary', plan.toString()],
      ]) {
        const url = `/api/admin/content/${type}/${id}`;
        const response = await http()
          .get(url)
          .set('Cookie', await asAdmin())
          .expect(200);
        expect(response.body).toMatchObject({ id, isHidden: true });
        await http()
          .get(url)
          .set('Cookie', await asUser())
          .expect(403);
        await http().get(url).expect(401);
      }
    });

    it('deletes a post with its comments, likes and image files', async () => {
      const postId = await post();
      await comment(postId);
      await col('postlikes').insertOne({ postId, userId });
      const reportId = await openReport('post', postId);

      await http()
        .delete(`/api/admin/content/post/${postId.toString()}`)
        .set('Cookie', await asAdmin())
        .expect(200);

      expect(await col('posts').countDocuments()).toBe(0);
      expect(await col('postcomments').countDocuments()).toBe(0);
      expect(await col('postlikes').countDocuments()).toBe(0);
      expect(postFiles.remove).toHaveBeenCalledWith(['post-img.png']);
      // Its open report is settled too.
      expect(
        await col('contentreports').findOne({
          _id: new Types.ObjectId(reportId),
        }),
      ).toMatchObject({ status: 'deleted', resolvedBy: adminId });
      expect(await audit('CONTENT_DELETED')).toMatchObject({
        targetType: 'post',
        targetId: postId.toString(),
      });
    });

    it('hides an itinerary and a comment', async () => {
      const itineraryId = await itinerary();
      const postId = await post();
      const commentId = await comment(postId);
      const cookie = await asAdmin();

      await http()
        .patch(`/api/admin/content/itinerary/${itineraryId.toString()}/hide`)
        .set('Cookie', cookie)
        .expect(200);
      await http()
        .patch(`/api/admin/content/comment/${commentId.toString()}/hide`)
        .set('Cookie', cookie)
        .expect(200);

      expect((await col('itineraries').findOne({}))!.isHidden).toBe(true);
      expect((await col('postcomments').findOne({}))!.isHidden).toBe(true);
      expect((await col('posts').findOne({ _id: postId }))!.commentCount).toBe(
        0,
      );
      expect(blogNotifications.commentModerated).toHaveBeenCalled();
    });

    it('missing content is 404; a bad type or id is 400', async () => {
      const cookie = await asAdmin();
      await http()
        .patch(
          `/api/admin/content/review/${new Types.ObjectId().toString()}/hide`,
        )
        .set('Cookie', cookie)
        .expect(404);
      await http()
        .delete(`/api/admin/content/user/${new Types.ObjectId().toString()}`)
        .set('Cookie', cookie)
        .expect(400);
      await http()
        .delete('/api/admin/content/post/abc')
        .set('Cookie', cookie)
        .expect(400);
    });
  });

  describe('ACC-12: reviews by a deactivated account', () => {
    it('show "Deleted user"', async () => {
      const { hotelId } = await hotelWithReviews([4]);
      await col('users').updateOne(
        { _id: authorId },
        { $set: { status: UserStatus.DEACTIVATED } },
      );

      const list = await moduleRef
        .get(ReviewsService)
        .listForHotel(hotelId.toString(), {});

      expect(list.items[0].reviewerName).toBe(DELETED_USER);
    });
  });
});
