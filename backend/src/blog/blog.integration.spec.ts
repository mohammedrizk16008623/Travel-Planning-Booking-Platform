import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { Itinerary } from '../itineraries/schemas/itinerary.schema';
import { fakeConnection } from '../itineraries/testing/fake-transaction';
import {
  GIF_HEADER,
  PNG_HEADER,
  pngOfSize,
} from '../itineraries/testing/image-fixtures';
import { mockQuery } from '../itineraries/testing/mock-query';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { BlogAuthGuard, RegisteredUserGuard } from './auth/blog-auth.guard';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthorsService } from './authors.service';
import { BlogNotificationsService } from './blog-notifications.service';
import {
  AuthorsController,
  CommentsController,
  PostImageFilesController,
  TagsController,
} from './blog-routes.controller';
import { CommentsService } from './comments.service';
import { LikesService } from './likes.service';
import { PostAccessService } from './post-access.service';
import { PostImagesService } from './post-images.service';
import { PostsController } from './posts.controller';
import { PostsService } from './posts.service';
import { PostComment } from './schemas/post-comment.schema';
import { PostLike } from './schemas/post-like.schema';
import { Post, PostStatus } from './schemas/post.schema';
import { PostImageStorageService } from './storage/post-image-storage.service';

/**
 * Real guards -> ValidationPipe -> controllers -> REAL services, with fake
 * database models. Checks the BLG rules end to end over HTTP.
 */

const AUTHOR_ID = new Types.ObjectId();
const OTHER_ID = new Types.ObjectId();
const ADMIN_ID = new Types.ObjectId();

const users: Record<
  string,
  { name: string; role: UserRole; status: UserStatus }
> = {
  [AUTHOR_ID.toString()]: {
    name: 'Tarek',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
  },
  [OTHER_ID.toString()]: {
    name: 'Mona',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
  },
  [ADMIN_ID.toString()]: {
    name: 'Admin',
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  },
};

interface ImageDoc {
  _id: Types.ObjectId;
  fileName: string;
  mimeType: string;
  size: number;
}

function storedPost(overrides: Record<string, unknown> = {}) {
  const images: ImageDoc[] = [];
  return {
    _id: new Types.ObjectId(),
    authorId: AUTHOR_ID,
    title: 'Cairo food guide',
    body: 'Koshary first.',
    tags: ['food'],
    status: PostStatus.PUBLISHED,
    publishedAt: new Date('2026-11-01T10:00:00Z'),
    images,
    likeCount: 0,
    commentCount: 0,
    isHidden: false,
    itineraryId: null,
    createdAt: new Date('2026-11-01T09:00:00Z'),
    updatedAt: new Date('2026-11-01T10:00:00Z'),
    ...overrides,
  };
}

/** A post as a Mongoose document: images.id() and save(). */
function postDocument(overrides: Record<string, unknown> = {}) {
  const post = storedPost(overrides);
  const images = Object.assign([...post.images], {
    id: (imageId: string) =>
      post.images.find((image) => image._id.toString() === imageId) ?? null,
  });
  return { ...post, images, save: jest.fn(() => Promise.resolve()) };
}

describe('Blog (controllers + validation + real services)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let uploadsDir: string;

  const postModel = {
    create: jest.fn(),
    findById: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    exists: jest.fn(),
    updateOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findOneAndDelete: jest.fn(),
    countDocuments: jest.fn(),
    aggregate: jest.fn(),
  };
  const commentModel = {
    create: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    exists: jest.fn(),
    countDocuments: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findOneAndDelete: jest.fn(),
    deleteMany: jest.fn(),
  };
  const likeModel = {
    create: jest.fn(),
    exists: jest.fn(),
    deleteOne: jest.fn(),
    deleteMany: jest.fn(),
  };
  /**
   * Login sessions (ACC-06), as stored on the user document: the active
   * session id, whether a refresh token is still held (cleared on logout)
   * and the last activity (expires after 30 minutes of inactivity).
   */
  interface SessionState {
    activeSessionId: string | null;
    refreshTokenHash: string | null;
    lastSessionActivity: Date | null;
  }
  const sessions = new Map<string, SessionState>();
  let sessionCounter = 0;

  /** Logs the user in: a new active session (replacing any older one). */
  function startSession(userId: Types.ObjectId): string {
    const sid = `blog-test-session-${++sessionCounter}`;
    sessions.set(userId.toString(), {
      activeSessionId: sid,
      refreshTokenHash: 'hashed-refresh-token',
      lastSessionActivity: new Date(),
    });
    return sid;
  }

  interface SessionFilter {
    _id: Types.ObjectId | string;
    status: UserStatus;
    activeSessionId: string;
    refreshTokenHash: { $type: 'string' };
    lastSessionActivity: { $gt: Date; $lte: Date };
  }

  const userModel = {
    findById: jest.fn((id: Types.ObjectId | string) => {
      const user = users[id.toString()];
      return mockQuery(user ? { _id: new Types.ObjectId(id), ...user } : null);
    }),
    find: jest.fn(() => mockQuery<unknown[]>([])),
    distinct: jest.fn(() => mockQuery<Types.ObjectId[]>([])),
    /**
     * Evaluates the guard's atomic session check the way MongoDB would, so
     * logged-out, replaced and expired sessions really fail to match.
     */
    updateOne: jest.fn(
      (
        filter: SessionFilter,
        update: { $set: { lastSessionActivity: Date } },
      ) => {
        const userId = filter._id.toString();
        const session = sessions.get(userId);
        const activity = session?.lastSessionActivity;
        const matched =
          session !== undefined &&
          users[userId]?.status === filter.status &&
          session.activeSessionId === filter.activeSessionId &&
          typeof session.refreshTokenHash === 'string' &&
          activity instanceof Date &&
          activity > filter.lastSessionActivity.$gt &&
          activity <= filter.lastSessionActivity.$lte;
        if (matched) {
          session.lastSessionActivity = update.$set.lastSessionActivity;
        }
        return Promise.resolve({
          acknowledged: true,
          matchedCount: matched ? 1 : 0,
          modifiedCount: matched ? 1 : 0,
        });
      },
    ),
    collection: { name: 'users' },
  };
  const itineraryModel = {
    exists: jest.fn(),
    findById: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
  };
  const connection = fakeConnection();
  /** The shared inbox; the blog's calls to it are checked below. */
  const notificationsService = {
    notify: jest.fn((): Promise<void> => Promise.resolve()),
  };

  /**
   * The access_token cookie POST /api/auth/login sets (ACC-04, ACC-06): an
   * access token bound to the user's current session (one is started if the
   * user has none). `claims` overrides fields to build invalid tokens.
   */
  const cookieFor = async (
    userId: Types.ObjectId,
    claims: Record<string, unknown> = {},
  ) => {
    const sid =
      sessions.get(userId.toString())?.activeSessionId ?? startSession(userId);
    const token = await jwt.signAsync({
      sub: userId.toString(),
      email: 'x@example.com',
      role: users[userId.toString()].role,
      type: 'access',
      sid,
      ...claims,
    });
    return `access_token=${token}`;
  };

  /** What the post page needs besides the post itself. */
  function stubPostPage(post: ReturnType<typeof storedPost>) {
    postModel.findById.mockReturnValue(mockQuery(post));
    commentModel.find.mockReturnValue(mockQuery([]));
    commentModel.countDocuments.mockReturnValue(mockQuery(0));
    likeModel.exists.mockReturnValue(mockQuery(null));
  }

  beforeAll(async () => {
    uploadsDir = mkdtempSync(join(tmpdir(), 'blog-uploads-'));
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [
        PostsController,
        CommentsController,
        TagsController,
        AuthorsController,
        PostImageFilesController,
      ],
      providers: [
        PostsService,
        CommentsService,
        LikesService,
        PostImagesService,
        AuthorsService,
        PostAccessService,
        BlogNotificationsService,
        { provide: NotificationsService, useValue: notificationsService },
        BlogAuthGuard,
        RegisteredUserGuard,
        {
          provide: PostImageStorageService,
          useFactory: () =>
            new PostImageStorageService({
              get: () => uploadsDir,
            } as unknown as ConfigService),
        },
        { provide: getModelToken(Post.name), useValue: postModel },
        { provide: getModelToken(PostComment.name), useValue: commentModel },
        { provide: getModelToken(PostLike.name), useValue: likeModel },
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getModelToken(Itinerary.name), useValue: itineraryModel },
        { provide: getConnectionToken(), useValue: connection },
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
  });

  afterAll(async () => {
    await app.close();
    rmSync(uploadsDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    // Every test starts with everyone logged out; cookieFor() logs in.
    sessions.clear();
  });

  describe('POST /api/posts (BLG-01, BLG-08)', () => {
    it('creates a draft by default, with normalised and de-duplicated tags', async () => {
      const created = storedPost({
        status: PostStatus.DRAFT,
        publishedAt: null,
      });
      postModel.create.mockResolvedValue(created);
      stubPostPage(created);

      const response = await request(app.getHttpServer())
        .post('/api/posts')
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({
          title: '  Cairo food guide ',
          body: 'Koshary first.',
          tags: ['Food', '#food', ' Street  Food '],
        });

      expect(response.status).toBe(201);
      expect(postModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          authorId: AUTHOR_ID,
          title: 'Cairo food guide',
          tags: ['food', 'street food'],
          status: PostStatus.DRAFT,
          publishedAt: null,
        }),
      );
      expect(response.body).toMatchObject({ status: 'draft', isMine: true });
    });

    it('sets the publication date when created as published', async () => {
      const created = storedPost();
      postModel.create.mockResolvedValue(created);
      stubPostPage(created);

      await request(app.getHttpServer())
        .post('/api/posts')
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({ title: 'T', body: 'B', status: 'published' })
        .expect(201);

      expect(postModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          publishedAt: expect.any(Date) as Date,
        }),
      );
    });

    it.each([
      [{ body: 'B' }, 'missing title'],
      [{ title: '   ', body: 'B' }, 'blank title'],
      [{ title: 'T' }, 'missing body'],
      [{ title: null, body: 'B' }, 'null title'],
      [
        { title: 'T', body: 'B', tags: ['a', 'b', 'c', 'd', 'e', 'f'] },
        '6 tags',
      ],
      [{ title: 'T', body: 'B', tags: ['x'.repeat(31)] }, 'a 31-character tag'],
      [{ title: 'T', body: 'B', tags: ['#'] }, 'an empty tag'],
      [{ title: 'T', body: 'B', status: 'archived' }, 'unknown status'],
      [
        { title: 'T', body: 'B', authorId: OTHER_ID },
        'an authorId in the body',
      ],
    ])('rejects %j (%s) with 400', async (...[body]: [object, string]) => {
      const response = await request(app.getHttpServer())
        .post('/api/posts')
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send(body);
      expect(response.status).toBe(400);
      expect(postModel.create).not.toHaveBeenCalled();
    });

    it('accepts 5 tags once duplicates are removed', async () => {
      const created = storedPost();
      postModel.create.mockResolvedValue(created);
      stubPostPage(created);

      await request(app.getHttpServer())
        .post('/api/posts')
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({ title: 'T', body: 'B', tags: ['a', 'b', 'c', 'd', 'e', 'A'] })
        .expect(201);
    });

    it('refuses admins and moderators (403): posting is for registered users', async () => {
      await request(app.getHttpServer())
        .post('/api/posts')
        .set('Cookie', await cookieFor(ADMIN_ID))
        .send({ title: 'T', body: 'B' })
        .expect(403);
    });
  });

  describe('GET /api/posts/:id (BLG-02)', () => {
    it('shows a published post to a guest', async () => {
      const post = storedPost({ likeCount: 3, commentCount: 1 });
      stubPostPage(post);

      const response = await request(app.getHttpServer())
        .get(`/api/posts/${post._id.toString()}`)
        .expect(200);

      expect(response.body).toMatchObject({
        title: 'Cairo food guide',
        author: { id: AUTHOR_ID.toString(), name: 'Tarek' },
        likeCount: 3,
        likedByMe: false,
        isMine: false,
        comments: { items: [], page: 1, pageSize: 10, total: 0 },
      });
    });

    it('hides a draft from guests and other users (404)', async () => {
      const draft = storedPost({ status: PostStatus.DRAFT, publishedAt: null });
      stubPostPage(draft);

      await request(app.getHttpServer())
        .get(`/api/posts/${draft._id.toString()}`)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/posts/${draft._id.toString()}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(404);
    });

    it('shows a draft to its author', async () => {
      const draft = storedPost({ status: PostStatus.DRAFT, publishedAt: null });
      stubPostPage(draft);

      const response = await request(app.getHttpServer())
        .get(`/api/posts/${draft._id.toString()}`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .expect(200);
      expect(response.body).toMatchObject({ status: 'draft', isMine: true });
    });

    it('hides a post whose author was deactivated (ACC-12)', async () => {
      const ghostId = new Types.ObjectId();
      users[ghostId.toString()] = {
        name: 'Gone',
        role: UserRole.USER,
        status: UserStatus.DEACTIVATED,
      };
      const post = storedPost({ authorId: ghostId });
      stubPostPage(post);

      await request(app.getHttpServer())
        .get(`/api/posts/${post._id.toString()}`)
        .expect(404);
    });

    it('shows hidden comments only to their author (GEN-10)', async () => {
      const post = storedPost();
      stubPostPage(post);

      await request(app.getHttpServer())
        .get(`/api/posts/${post._id.toString()}`)
        .expect(200);
      expect(commentModel.find).toHaveBeenLastCalledWith({
        postId: post._id,
        $or: [{ isHidden: false }],
      });

      await request(app.getHttpServer())
        .get(`/api/posts/${post._id.toString()}?commentsPage=2`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(200);
      expect(commentModel.find).toHaveBeenLastCalledWith({
        postId: post._id,
        $or: [{ isHidden: false }, { authorId: OTHER_ID }],
      });
    });

    it('shows "Deleted user" for comments by a deactivated account (ACC-12)', async () => {
      const post = storedPost();
      stubPostPage(post);
      const ghostId = new Types.ObjectId();
      const comment = {
        _id: new Types.ObjectId(),
        postId: post._id,
        authorId: ghostId,
        body: 'Nice',
        isHidden: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      commentModel.find.mockReturnValue(mockQuery([comment]));
      commentModel.countDocuments.mockReturnValue(mockQuery(1));
      userModel.find.mockReturnValueOnce(
        mockQuery([
          { _id: ghostId, name: 'Gone', status: UserStatus.DEACTIVATED },
        ]),
      );

      const response = await request(app.getHttpServer())
        .get(`/api/posts/${post._id.toString()}`)
        .expect(200);
      const body = response.body as {
        comments: { items: { author: unknown }[] };
      };
      expect(body.comments.items[0].author).toEqual({
        id: null,
        name: 'Deleted user',
      });
    });
  });

  describe('PATCH /api/posts/:id (BLG-04, BLG-08)', () => {
    it('publishing a draft sets its date; unpublishing keeps it', async () => {
      const draft = postDocument({
        status: PostStatus.DRAFT,
        publishedAt: null,
      });
      postModel.findOne.mockReturnValue(mockQuery(draft));
      stubPostPage(storedPost());

      await request(app.getHttpServer())
        .patch(`/api/posts/${draft._id.toString()}`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({ status: 'published', tags: ['New'] })
        .expect(200);

      expect(draft.save).toHaveBeenCalled();
      expect(draft.status).toBe('published');
      expect(draft.tags).toEqual(['new']);
      const firstDate = draft.publishedAt;
      expect(firstDate).toBeInstanceOf(Date);

      await request(app.getHttpServer())
        .patch(`/api/posts/${draft._id.toString()}`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({ status: 'draft' })
        .expect(200);
      expect(draft.publishedAt).toBe(firstDate);
    });

    it("cannot edit someone else's post (404)", async () => {
      postModel.findOne.mockReturnValue(mockQuery(null));
      const id = new Types.ObjectId().toString();

      await request(app.getHttpServer())
        .patch(`/api/posts/${id}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ title: 'Mine now' })
        .expect(404);
      expect(postModel.findOne).toHaveBeenCalledWith({
        _id: new Types.ObjectId(id),
        authorId: OTHER_ID,
      });
    });

    it('rejects an empty update (400)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/posts/${new Types.ObjectId().toString()}`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({})
        .expect(400);
    });
  });

  describe('DELETE /api/posts/:id (BLG-04)', () => {
    it('deletes the post with its comments, likes and image files', async () => {
      const post = storedPost();
      // The image list is taken from the deleted document itself, so an
      // image added just before the delete is cleaned up too.
      postModel.findOneAndDelete.mockReturnValue(
        mockQuery({ _id: post._id, images: [{ fileName: 'late-upload' }] }),
      );
      commentModel.deleteMany.mockReturnValue(mockQuery({}));
      likeModel.deleteMany.mockReturnValue(mockQuery({}));

      await request(app.getHttpServer())
        .delete(`/api/posts/${post._id.toString()}`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .expect(204);

      expect(connection.transaction).toHaveBeenCalled();
      expect(postModel.findOneAndDelete).toHaveBeenCalledWith(
        { _id: post._id, authorId: AUTHOR_ID },
        expect.anything(),
      );
      expect(commentModel.deleteMany).toHaveBeenCalledWith(
        { postId: post._id },
        expect.anything(),
      );
      expect(likeModel.deleteMany).toHaveBeenCalledWith(
        { postId: post._id },
        expect.anything(),
      );
    });

    it("cannot delete someone else's post (404)", async () => {
      postModel.findOneAndDelete.mockReturnValue(mockQuery(null));

      await request(app.getHttpServer())
        .delete(`/api/posts/${new Types.ObjectId().toString()}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(404);
      expect(commentModel.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('Comments (BLG-05, BLG-07)', () => {
    it('adds a comment to a published post and counts it', async () => {
      const post = storedPost();
      postModel.findById.mockReturnValue(mockQuery(post));
      postModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));
      commentModel.create.mockImplementation(
        ([doc]: [Record<string, unknown>]) => [
          {
            toObject: () => ({
              _id: new Types.ObjectId(),
              isHidden: false,
              createdAt: new Date(),
              updatedAt: new Date(),
              ...doc,
            }),
          },
        ],
      );

      const response = await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/comments`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: '  Great tips  ' })
        .expect(201);

      expect(response.body).toMatchObject({
        body: 'Great tips',
        author: { id: OTHER_ID.toString(), name: 'Mona' },
      });
      expect(postModel.updateOne).toHaveBeenCalledWith(
        { _id: post._id, status: 'published', isHidden: false },
        { $inc: { commentCount: 1 } },
        expect.anything(),
      );
    });

    it.each([
      ['', 'empty'],
      ['    ', 'only spaces'],
      ['x'.repeat(501), '501 characters'],
    ])('rejects a comment that is %j (%s)', async (body) => {
      await request(app.getHttpServer())
        .post(`/api/posts/${new Types.ObjectId().toString()}/comments`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body })
        .expect(400);
    });

    it('accepts exactly 500 characters', async () => {
      const post = storedPost();
      postModel.findById.mockReturnValue(mockQuery(post));
      postModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));
      commentModel.create.mockImplementation(
        ([doc]: [Record<string, unknown>]) => [
          {
            toObject: () => ({
              _id: new Types.ObjectId(),
              isHidden: false,
              createdAt: new Date(),
              updatedAt: new Date(),
              ...doc,
            }),
          },
        ],
      );
      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/comments`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'x'.repeat(500) })
        .expect(201);
    });

    it('cannot comment on a draft: 404 for others, 400 for its author', async () => {
      const draft = storedPost({ status: PostStatus.DRAFT, publishedAt: null });
      postModel.findById.mockReturnValue(mockQuery(draft));

      await request(app.getHttpServer())
        .post(`/api/posts/${draft._id.toString()}/comments`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Hi' })
        .expect(404);
      await request(app.getHttpServer())
        .post(`/api/posts/${draft._id.toString()}/comments`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({ body: 'Hi' })
        .expect(400);
      expect(commentModel.create).not.toHaveBeenCalled();
    });

    it("cannot edit someone else's comment (404)", async () => {
      commentModel.findOne.mockReturnValue(mockQuery(null));
      const id = new Types.ObjectId().toString();

      await request(app.getHttpServer())
        .patch(`/api/comments/${id}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Edited' })
        .expect(404);
      expect(commentModel.findOne).toHaveBeenCalledWith({
        _id: new Types.ObjectId(id),
        authorId: OTHER_ID,
      });
      expect(commentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('edits my comment on a published post', async () => {
      const post = storedPost();
      const commentId = new Types.ObjectId();
      commentModel.findOne.mockReturnValue(
        mockQuery({ postId: post._id, isHidden: false }),
      );
      postModel.findById.mockReturnValue(mockQuery(post));
      commentModel.findOneAndUpdate.mockReturnValue(
        mockQuery({
          _id: commentId,
          postId: post._id,
          authorId: OTHER_ID,
          body: 'Edited',
          isHidden: false,
          createdAt: new Date('2026-11-01T10:00:00Z'),
          updatedAt: new Date('2026-11-01T11:00:00Z'),
        }),
      );

      const response = await request(app.getHttpServer())
        .patch(`/api/comments/${commentId.toString()}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Edited' })
        .expect(200);
      expect(response.body).toMatchObject({ body: 'Edited', edited: true });
      expect(commentModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: commentId, authorId: OTHER_ID, isHidden: false },
        { $set: { body: 'Edited' } },
        expect.anything(),
      );
    });

    it('cannot edit a comment a moderator hid (403, GEN-10)', async () => {
      commentModel.findOne.mockReturnValue(
        mockQuery({ postId: new Types.ObjectId(), isHidden: true }),
      );

      await request(app.getHttpServer())
        .patch(`/api/comments/${new Types.ObjectId().toString()}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Sneaky edit' })
        .expect(403);
      expect(commentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('cannot edit a comment once its post is no longer visible (404)', async () => {
      const draft = storedPost({ status: PostStatus.DRAFT, publishedAt: null });
      commentModel.findOne.mockReturnValue(
        mockQuery({ postId: draft._id, isHidden: false }),
      );
      postModel.findById.mockReturnValue(mockQuery(draft));

      await request(app.getHttpServer())
        .patch(`/api/comments/${new Types.ObjectId().toString()}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Edited' })
        .expect(404);
      expect(commentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('hiding a comment (GEN-10 hook) lowers the public count; unhiding raises it', async () => {
      const comments = app.get(CommentsService);
      const postId = new Types.ObjectId();
      const commentId = new Types.ObjectId();
      commentModel.findOneAndUpdate.mockReturnValue(
        mockQuery({ _id: commentId, postId, authorId: OTHER_ID }),
      );
      postModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));

      await comments.setHidden(commentId.toString(), true);
      expect(commentModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: commentId, isHidden: false },
        { $set: { isHidden: true } },
        expect.anything(),
      );
      expect(postModel.updateOne).toHaveBeenLastCalledWith(
        { _id: postId, commentCount: { $gt: 0 } },
        { $inc: { commentCount: -1 } },
        expect.anything(),
      );

      await comments.setHidden(commentId.toString(), false);
      expect(postModel.updateOne).toHaveBeenLastCalledWith(
        { _id: postId },
        { $inc: { commentCount: 1 } },
        expect.anything(),
      );
    });

    it('hiding an already hidden comment changes nothing; a missing one is 404', async () => {
      const comments = app.get(CommentsService);
      commentModel.findOneAndUpdate.mockReturnValue(mockQuery(null));
      commentModel.exists
        .mockReturnValueOnce(mockQuery({ _id: new Types.ObjectId() }))
        .mockReturnValueOnce(mockQuery(null));

      await comments.setHidden(new Types.ObjectId().toString(), true);
      expect(postModel.updateOne).not.toHaveBeenCalled();
      await expect(
        comments.setHidden(new Types.ObjectId().toString(), true),
      ).rejects.toThrow('Comment not found');
    });

    it('deleting a hidden comment does not lower the count again', async () => {
      commentModel.findOneAndDelete.mockReturnValue(
        mockQuery({
          _id: new Types.ObjectId(),
          postId: new Types.ObjectId(),
          isHidden: true,
        }),
      );

      await request(app.getHttpServer())
        .delete(`/api/comments/${new Types.ObjectId().toString()}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(204);
      expect(postModel.updateOne).not.toHaveBeenCalled();
    });

    it('deleting my comment lowers the comment count', async () => {
      const postId = new Types.ObjectId();
      commentModel.findOneAndDelete.mockReturnValue(
        mockQuery({ _id: new Types.ObjectId(), postId, isHidden: false }),
      );
      postModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));

      await request(app.getHttpServer())
        .delete(`/api/comments/${new Types.ObjectId().toString()}`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(204);
      expect(postModel.updateOne).toHaveBeenCalledWith(
        { _id: postId, commentCount: { $gt: 0 } },
        { $inc: { commentCount: -1 } },
        expect.anything(),
      );
    });
  });

  describe('Likes (BLG-06)', () => {
    it('likes once and returns the new count', async () => {
      const post = storedPost({ likeCount: 4 });
      postModel.findById.mockReturnValue(mockQuery(post));
      likeModel.create.mockResolvedValue([{}]);
      postModel.findOneAndUpdate.mockReturnValue(mockQuery({ likeCount: 5 }));

      const response = await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/like`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(201);
      expect(response.body).toEqual({
        postId: post._id.toString(),
        liked: true,
        likeCount: 5,
      });
      expect(postModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: post._id, status: 'published', isHidden: false },
        { $inc: { likeCount: 1 } },
        expect.objectContaining({ new: true }),
      );
    });

    it('a second like is rejected with 409 (unique index)', async () => {
      const post = storedPost();
      postModel.findById.mockReturnValue(mockQuery(post));
      likeModel.create.mockRejectedValue(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );

      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/like`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(409);
      expect(postModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('removing a like that does not exist gives 404 and changes nothing', async () => {
      const post = storedPost();
      postModel.findById.mockReturnValue(mockQuery(post));
      likeModel.deleteOne.mockReturnValue(mockQuery({ deletedCount: 0 }));

      const response = await request(app.getHttpServer())
        .delete(`/api/posts/${post._id.toString()}/like`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(404);
      expect(response.body).toMatchObject({
        message: 'You have not liked this post',
      });
      expect(postModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("unliking someone else's draft is 'Post not found' (no existence leak)", async () => {
      const draft = storedPost({ status: PostStatus.DRAFT, publishedAt: null });
      postModel.findById.mockReturnValue(mockQuery(draft));

      const response = await request(app.getHttpServer())
        .delete(`/api/posts/${draft._id.toString()}/like`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(404);
      expect(response.body).toMatchObject({ message: 'Post not found' });
      expect(likeModel.deleteOne).not.toHaveBeenCalled();
    });

    it('removing my like lowers the count', async () => {
      const post = storedPost({ likeCount: 1 });
      postModel.findById.mockReturnValue(mockQuery(post));
      likeModel.deleteOne.mockReturnValue(mockQuery({ deletedCount: 1 }));
      postModel.findOneAndUpdate.mockReturnValue(mockQuery({ likeCount: 0 }));

      const response = await request(app.getHttpServer())
        .delete(`/api/posts/${post._id.toString()}/like`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(200);
      expect(response.body).toEqual({
        postId: post._id.toString(),
        liked: false,
        likeCount: 0,
      });
    });
  });

  describe('GET /api/posts (BLG-02, BLG-09)', () => {
    it.each(['0', '100001', '1e300'])(
      'rejects page=%s with 400',
      async (page) => {
        await request(app.getHttpServer())
          .get(`/api/posts?page=${page}`)
          .expect(400);
        expect(postModel.aggregate).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['newest', { publishedAt: -1, _id: -1 }],
      ['oldest', { publishedAt: 1, _id: 1 }],
      ['popular', { interactionScore: -1, publishedAt: -1, _id: -1 }],
    ])('sort=%s orders the list accordingly', async (sort, expected) => {
      userModel.distinct.mockReturnValue(mockQuery([]));
      postModel.aggregate.mockReturnValue(
        mockQuery([{ items: [], total: [] }]),
      );

      await request(app.getHttpServer())
        .get(`/api/posts?sort=${sort}`)
        .expect(200);

      const [pipeline] = postModel.aggregate.mock.calls[0] as [
        Record<string, unknown>[],
      ];
      const sortStage = pipeline.find((stage) => '$sort' in stage) as {
        $sort: Record<string, number>;
      };
      expect(sortStage.$sort).toEqual(expected);
    });

    it('filters out deactivated authors and searches author names by id', async () => {
      const ghostId = new Types.ObjectId();
      userModel.distinct
        .mockReturnValueOnce(mockQuery([ghostId]))
        .mockReturnValueOnce(mockQuery([OTHER_ID]));
      postModel.aggregate.mockReturnValue(
        mockQuery([{ items: [], total: [] }]),
      );

      await request(app.getHttpServer()).get('/api/posts?q=mona').expect(200);

      const [pipeline] = postModel.aggregate.mock.calls[0] as [
        Record<string, unknown>[],
      ];
      const { $and } = (pipeline[0] as { $match: { $and: unknown[] } }).$match;
      expect($and).toEqual(
        expect.arrayContaining([
          { status: 'published', isHidden: false },
          { authorId: { $nin: [ghostId] } },
          {
            $or: [
              { title: /mona/i },
              { tags: /mona/i },
              { authorId: { $in: [OTHER_ID] } },
            ],
          },
        ]),
      );
    });
  });

  describe('Images (BLG-10, GEN-08)', () => {
    const upload = async (postId: string, file: Buffer, name = 'photo.png') =>
      request(app.getHttpServer())
        .post(`/api/posts/${postId}/images`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .attach('image', file, name);

    it('stores a PNG under a random name and returns its URL', async () => {
      const post = postDocument();
      const saved = postDocument();
      postModel.findOne
        .mockReturnValueOnce(mockQuery(post))
        .mockImplementationOnce(() => {
          const name = readdirSync(join(uploadsDir, 'posts'))[0];
          saved.images.push({
            _id: new Types.ObjectId(),
            fileName: name,
            mimeType: 'image/png',
            size: 20,
          });
          return mockQuery(saved);
        });
      postModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));

      const response = await upload(
        post._id.toString(),
        Buffer.concat([PNG_HEADER, Buffer.alloc(12)]),
      );

      expect(response.status).toBe(201);
      const body = response.body as { images: { url: string }[] };
      expect(body.images[0].url).toMatch(
        /^\/api\/post-images\/[0-9a-f-]{36}\.png$/,
      );
      // The 5-image limit is checked by the database in the same update.
      expect(postModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({ 'images.4': { $exists: false } }),
        expect.anything(),
      );
    });

    it('rejects a GIF even when named .png (400)', async () => {
      const response = await upload(
        new Types.ObjectId().toString(),
        Buffer.concat([GIF_HEADER, Buffer.alloc(12)]),
      );
      expect(response.status).toBe(400);
    });

    it('rejects a file over 5 MB (413)', async () => {
      const response = await upload(
        new Types.ObjectId().toString(),
        pngOfSize(5 * 1024 * 1024 + 1),
      );
      expect(response.status).toBe(413);
    });

    it('rejects a 6th image (409)', async () => {
      const post = postDocument();
      for (let i = 0; i < 5; i++) {
        post.images.push({
          _id: new Types.ObjectId(),
          fileName: 'x.png',
          mimeType: 'image/png',
          size: 1,
        });
      }
      postModel.findOne.mockReturnValue(mockQuery(post));

      const response = await upload(post._id.toString(), PNG_HEADER);
      expect(response.status).toBe(409);
      expect(postModel.updateOne).not.toHaveBeenCalled();
    });

    it('requires a file in the "image" field (400)', async () => {
      await request(app.getHttpServer())
        .post(`/api/posts/${new Types.ObjectId().toString()}/images`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .expect(400);
    });
  });

  describe('GET /api/authors/:id (BLG-12)', () => {
    it('is 404 for a deactivated account', async () => {
      const ghostId = new Types.ObjectId();
      users[ghostId.toString()] = {
        name: 'Gone',
        role: UserRole.USER,
        status: UserStatus.DEACTIVATED,
      };
      await request(app.getHttpServer())
        .get(`/api/authors/${ghostId.toString()}`)
        .expect(404);
    });

    it('is 404 for an admin (not a blog author)', async () => {
      await request(app.getHttpServer())
        .get(`/api/authors/${ADMIN_ID.toString()}`)
        .expect(404);
    });

    it('shows name, join date, published posts and public itineraries', async () => {
      userModel.findById.mockReturnValueOnce(
        mockQuery({
          _id: AUTHOR_ID,
          name: 'Tarek',
          role: UserRole.USER,
          status: UserStatus.SUSPENDED, // suspended: content stays visible
          createdAt: new Date('2026-10-01T00:00:00Z'),
        }),
      );
      postModel.aggregate.mockReturnValue(
        mockQuery([{ items: [], total: [] }]),
      );
      itineraryModel.find.mockReturnValue(mockQuery([]));
      itineraryModel.countDocuments.mockReturnValue(mockQuery(0));

      const response = await request(app.getHttpServer())
        .get(`/api/authors/${AUTHOR_ID.toString()}`)
        .expect(200);

      expect(response.body).toMatchObject({
        id: AUTHOR_ID.toString(),
        name: 'Tarek',
        joinedAt: '2026-10-01T00:00:00.000Z',
        posts: { items: [], total: 0 },
        publicItineraries: { items: [], total: 0 },
      });
      expect(itineraryModel.find).toHaveBeenCalledWith({
        ownerId: AUTHOR_ID,
        visibility: 'public',
        isHidden: false,
      });
    });
  });

  /**
   * ACC-06: the blog routes use the shared login guard, so a session that
   * was logged out, replaced by a newer login or expired must be refused
   * here too, even though its access token is still correctly signed.
   */
  describe('In-app notifications (section 6.7)', () => {
    function stubComment(post: ReturnType<typeof storedPost>) {
      postModel.findById.mockReturnValue(mockQuery(post));
      postModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));
      commentModel.create.mockImplementation(
        ([doc]: [Record<string, unknown>]) => [
          {
            toObject: () => ({
              _id: new Types.ObjectId(),
              isHidden: false,
              createdAt: new Date(),
              updatedAt: new Date(),
              ...doc,
            }),
          },
        ],
      );
    }

    function stubLike(post: ReturnType<typeof storedPost>) {
      postModel.findById.mockReturnValue(mockQuery(post));
      likeModel.create.mockResolvedValue([{}]);
      postModel.findOneAndUpdate.mockReturnValue(mockQuery({ likeCount: 1 }));
    }

    it("a comment notifies the post's author (BLG-05)", async () => {
      const post = storedPost();
      stubComment(post);

      const response = await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/comments`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Great tips' })
        .expect(201);

      expect(notificationsService.notify).toHaveBeenCalledTimes(1);
      expect(notificationsService.notify).toHaveBeenCalledWith(
        AUTHOR_ID.toString(),
        {
          type: 'blog_comment',
          title: 'New comment on your post',
          message: 'Mona commented on "Cairo food guide".',
          data: {
            postId: post._id.toString(),
            commentId: (response.body as { id: string }).id,
            actorId: OTHER_ID.toString(),
          },
        },
        undefined,
      );
    });

    it('commenting on my own post notifies nobody', async () => {
      const post = storedPost();
      stubComment(post);

      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/comments`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .send({ body: 'Thanks for reading' })
        .expect(201);
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('a failing notification never fails the comment itself', async () => {
      const post = storedPost();
      stubComment(post);
      notificationsService.notify.mockRejectedValueOnce(
        new Error('database down'),
      );

      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/comments`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Still saved' })
        .expect(201);
    });

    it('shortens a long post title in the message', async () => {
      const post = storedPost({ title: 'T'.repeat(150) });
      stubComment(post);

      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/comments`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .send({ body: 'Nice' })
        .expect(201);
      const [, notification] = notificationsService.notify.mock
        .calls[0] as unknown as [string, { message: string }];
      expect(notification.message).toBe(
        `Mona commented on "${'T'.repeat(79)}…".`,
      );
    });

    it("a like notifies the post's author, once per person (BLG-06)", async () => {
      const post = storedPost();
      stubLike(post);

      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/like`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(201);

      expect(notificationsService.notify).toHaveBeenCalledWith(
        AUTHOR_ID.toString(),
        {
          type: 'blog_like',
          title: 'New like on your post',
          message: 'Mona liked "Cairo food guide".',
          data: { postId: post._id.toString(), actorId: OTHER_ID.toString() },
        },
        // Liking, unliking and liking again gives one notification.
        {
          dedupeKey: `blog_like:${post._id.toString()}:${OTHER_ID.toString()}`,
        },
      );
    });

    it('liking my own post notifies nobody', async () => {
      const post = storedPost();
      stubLike(post);

      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/like`)
        .set('Cookie', await cookieFor(AUTHOR_ID))
        .expect(201);
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('a rejected second like (409) sends no notification', async () => {
      const post = storedPost();
      postModel.findById.mockReturnValue(mockQuery(post));
      likeModel.create.mockRejectedValue(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );

      await request(app.getHttpServer())
        .post(`/api/posts/${post._id.toString()}/like`)
        .set('Cookie', await cookieFor(OTHER_ID))
        .expect(409);
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('hiding and unhiding a comment notify its author (GEN-10)', async () => {
      const comments = app.get(CommentsService);
      const postId = new Types.ObjectId();
      const commentId = new Types.ObjectId();
      commentModel.findOneAndUpdate.mockReturnValue(
        mockQuery({ _id: commentId, postId, authorId: OTHER_ID }),
      );
      postModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));

      await comments.setHidden(commentId.toString(), true);
      expect(notificationsService.notify).toHaveBeenLastCalledWith(
        OTHER_ID.toString(),
        expect.objectContaining({
          type: 'blog_comment_hidden',
          data: { postId: postId.toString(), commentId: commentId.toString() },
        }),
        undefined,
      );

      await comments.setHidden(commentId.toString(), false);
      expect(notificationsService.notify).toHaveBeenLastCalledWith(
        OTHER_ID.toString(),
        expect.objectContaining({ type: 'blog_comment_unhidden' }),
        undefined,
      );
    });

    it('setting the same hidden value again notifies nobody', async () => {
      const comments = app.get(CommentsService);
      commentModel.findOneAndUpdate.mockReturnValue(mockQuery(null));
      commentModel.exists.mockReturnValue(mockQuery({ _id: 'x' }));

      await comments.setHidden(new Types.ObjectId().toString(), true);
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });
  });

  describe('Login sessions on blog routes (ACC-06)', () => {
    /** A request that needs login: 400 means the guard let it through. */
    const createPost = (cookie: string) =>
      request(app.getHttpServer())
        .post('/api/posts')
        .set('Cookie', cookie)
        .send({});

    it('accepts an active session and refreshes its last activity', async () => {
      const cookie = await cookieFor(AUTHOR_ID);
      const session = sessions.get(AUTHOR_ID.toString())!;
      const before = session.lastSessionActivity!;

      await createPost(cookie).expect(400); // passed login, failed validation

      expect(userModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: AUTHOR_ID,
          status: UserStatus.ACTIVE,
          activeSessionId: session.activeSessionId,
          refreshTokenHash: { $type: 'string' },
        }),
        { $set: { lastSessionActivity: expect.any(Date) as Date } },
      );
      expect(session.lastSessionActivity!.getTime()).toBeGreaterThanOrEqual(
        before.getTime(),
      );
    });

    it.each([
      [
        'logged out',
        (session: SessionState) => {
          session.activeSessionId = null;
          session.refreshTokenHash = null;
        },
      ],
      [
        'revoked (refresh token cleared)',
        (session: SessionState) => {
          session.refreshTokenHash = null;
        },
      ],
      [
        'expired after 30 minutes without activity',
        (session: SessionState) => {
          session.lastSessionActivity = new Date(Date.now() - 31 * 60 * 1000);
        },
      ],
    ])('rejects a session that was %s (401)', async (_case, change) => {
      const cookie = await cookieFor(AUTHOR_ID);
      change(sessions.get(AUTHOR_ID.toString())!);

      const response = await createPost(cookie).expect(401);
      expect(response.body).toMatchObject({
        message: 'Session expired or invalid',
      });
      expect(postModel.create).not.toHaveBeenCalled();
    });

    it('rejects the old session after a newer login replaced it (401)', async () => {
      const oldCookie = await cookieFor(AUTHOR_ID);
      startSession(AUTHOR_ID); // logged in again somewhere else
      const newCookie = await cookieFor(AUTHOR_ID);

      await createPost(oldCookie).expect(401);
      await createPost(newCookie).expect(400);
    });

    it.each([
      ['a refresh token instead of an access token', { type: 'refresh' }],
      ['no token type', { type: undefined }],
      ['no session id', { sid: undefined }],
      ['an empty session id', { sid: '' }],
      ['a session id that was never issued', { sid: 'forged-session' }],
    ])('rejects a token with %s (401)', async (_case, claims) => {
      const cookie = await cookieFor(AUTHOR_ID, claims);

      await createPost(cookie).expect(401);
      expect(postModel.create).not.toHaveBeenCalled();
    });

    it('rejects a token signed with a different secret (401)', async () => {
      const sid = startSession(AUTHOR_ID);
      const forged = await new JwtService({
        secret: 'not-the-server-secret',
      }).signAsync({
        sub: AUTHOR_ID.toString(),
        email: 'x@example.com',
        role: UserRole.USER,
        type: 'access',
        sid,
      });

      await createPost(`access_token=${forged}`).expect(401);
      expect(userModel.updateOne).not.toHaveBeenCalled();
    });

    it('treats a revoked session as a guest on routes guests may use', async () => {
      const draft = storedPost({ status: PostStatus.DRAFT, publishedAt: null });
      stubPostPage(draft);
      const cookie = await cookieFor(AUTHOR_ID);

      // While the session is active, the author sees their own draft...
      await request(app.getHttpServer())
        .get(`/api/posts/${draft._id.toString()}`)
        .set('Cookie', cookie)
        .expect(200);

      // ...after logging out, the same cookie is just a guest: 404.
      sessions.get(AUTHOR_ID.toString())!.refreshTokenHash = null;
      await request(app.getHttpServer())
        .get(`/api/posts/${draft._id.toString()}`)
        .set('Cookie', cookie)
        .expect(404);
    });
  });
});
