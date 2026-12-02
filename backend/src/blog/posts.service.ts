import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, PipelineStage, Types } from 'mongoose';

import { toItinerarySummary } from '../itineraries/itinerary-view';
import type { ItinerarySource } from '../itineraries/itinerary-view';
import {
  Itinerary,
  ItineraryVisibility,
} from '../itineraries/schemas/itinerary.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { BlogUser } from './auth/blog-auth.guard';
import { CommentsService } from './comments.service';
import {
  containsPattern,
  PAGE_SIZE,
  Page,
  rethrowVersionConflict,
  toPage,
} from './common/validation';
import {
  AttachItineraryDto,
  CreatePostDto,
  UpdatePostDto,
} from './dto/post.dto';
import { ListPostsQueryDto, MyPostsQueryDto, PostSort } from './dto/query.dto';
import { LikesService } from './likes.service';
import { PostAccessService } from './post-access.service';
import {
  AuthorSource,
  EXCERPT_LENGTH,
  PostSource,
  PostSummaryView,
  postDate,
  toAuthorView,
  toImageView,
  toMyPostSummary,
  toPostSummary,
} from './post-view';
import { PostComment } from './schemas/post-comment.schema';
import { PostLike } from './schemas/post-like.schema';
import { Post, PostDocument, PostStatus } from './schemas/post.schema';
import { PostImageStorageService } from './storage/post-image-storage.service';

/** A post plus its author, as produced by the listing pipeline. */
type ListedPost = PostSource & { author?: AuthorSource };

export interface PublicListOptions {
  /** Extra conditions on top of "published and visible". */
  match?: Record<string, unknown>;
  /** BLG-09: keyword in title, tags or author name. */
  q?: string;
  sort: PostSort;
  page: number;
}

@Injectable()
export class PostsService {
  constructor(
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
    @InjectModel(PostComment.name)
    private readonly commentModel: Model<PostComment>,
    @InjectModel(PostLike.name) private readonly likeModel: Model<PostLike>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<Itinerary>,
    @InjectConnection() private readonly connection: Connection,
    private readonly access: PostAccessService,
    private readonly comments: CommentsService,
    private readonly likes: LikesService,
    private readonly storage: PostImageStorageService,
  ) {}

  /** BLG-01: create a post as Draft (default) or Published. */
  async create(user: BlogUser, dto: CreatePostDto) {
    const status = dto.status ?? PostStatus.DRAFT;
    const post = await this.postModel.create({
      authorId: new Types.ObjectId(user.userId),
      title: dto.title,
      body: dto.body,
      tags: dto.tags ?? [],
      status,
      publishedAt: status === PostStatus.PUBLISHED ? new Date() : null,
    });
    return this.findOne(post._id.toString(), user, 1);
  }

  /** BLG-04 / BLG-08: edit your own post (title, body, tags, status). */
  async update(user: BlogUser, postId: string, dto: UpdatePostDto) {
    const changes = Object.entries(dto).filter(
      ([, value]) => value !== undefined,
    );
    if (changes.length === 0) {
      throw new BadRequestException('Nothing to update');
    }

    const post = await this.access.getOwnedOrThrow(user, postId);
    if (dto.title !== undefined) post.title = dto.title;
    if (dto.body !== undefined) post.body = dto.body;
    if (dto.tags !== undefined) post.tags = dto.tags;
    if (dto.status !== undefined) {
      post.status = dto.status;
      // The public date is the FIRST publication; unpublishing and
      // republishing keeps it.
      if (dto.status === PostStatus.PUBLISHED && !post.publishedAt) {
        post.publishedAt = new Date();
      }
    }

    await this.save(post);
    return this.findOne(postId, user, 1);
  }

  /** BLG-04: delete your own post with its comments, likes and images. */
  async remove(user: BlogUser, postId: string): Promise<void> {
    await this.deletePost(this.access.ownedFilter(user, postId));
  }

  /**
   * GEN-10 hook for the admin moderation flow: delete ANY post, with its
   * comments, likes and images, exactly like the author's own delete.
   */
  async adminRemove(postId: Types.ObjectId): Promise<void> {
    await this.deletePost({ _id: postId });
  }

  /**
   * GEN-10 hook for the admin moderation flow: hide (or show again) any
   * post. Hidden posts are visible only to their author and admins.
   */
  async setHidden(postId: Types.ObjectId, isHidden: boolean): Promise<void> {
    const result = await this.postModel
      .updateOne({ _id: postId }, { $set: { isHidden } })
      .exec();
    if (result.matchedCount === 0) {
      throw new NotFoundException('Post not found');
    }
  }

  /** GEN-09: true if the post exists and anyone may see it. */
  async isPubliclyVisible(postId: Types.ObjectId): Promise<boolean> {
    return (
      (await this.postModel
        .exists({ _id: postId, status: PostStatus.PUBLISHED, isHidden: false })
        .exec()) !== null
    );
  }

  private async deletePost(filter: Record<string, unknown>): Promise<void> {
    let fileNames: string[] = [];

    await this.connection.transaction(async (session) => {
      // The image list comes from the deleted document itself, so an image
      // uploaded just before the delete is still cleaned up (one uploaded
      // after it finds no post and removes its own file).
      const deleted = await this.postModel
        .findOneAndDelete(filter, { session })
        .select('images.fileName')
        .lean<{ _id: Types.ObjectId; images: { fileName: string }[] }>()
        .exec();
      if (!deleted) {
        throw new NotFoundException('Post not found');
      }
      fileNames = deleted.images.map((image) => image.fileName);
      await this.commentModel
        .deleteMany({ postId: deleted._id }, { session })
        .exec();
      await this.likeModel
        .deleteMany({ postId: deleted._id }, { session })
        .exec();
    });

    // Files last: if this fails the post is still fully deleted.
    await this.storage.remove(fileNames);
  }

  /**
   * BLG-02: the post page: title, author, date, body, tags, images, like
   * count and comments (oldest first, 10 per page). Drafts and hidden posts
   * only for their author and admins.
   */
  async findOne(postId: string, viewer: BlogUser | null, commentsPage: number) {
    const { post, author } = await this.access.getViewableOrThrow(
      postId,
      viewer,
    );
    const isAuthor = viewer?.userId === post.authorId.toString();

    const [comments, likedByMe, itinerary] = await Promise.all([
      this.comments.listForPost(post._id, viewer, commentsPage),
      this.likes.isLikedBy(post._id, viewer),
      this.attachedItinerary(post.itineraryId ?? null, viewer),
    ]);

    return {
      id: post._id.toString(),
      title: post.title,
      body: post.body,
      author: toAuthorView(author),
      date: postDate(post),
      status: post.status,
      tags: post.tags,
      images: post.images.map((image) => toImageView(image)),
      likeCount: post.likeCount,
      commentCount: post.commentCount,
      likedByMe,
      isMine: isAuthor,
      // Only shown to the people who can see a hidden post anyway.
      isHidden: post.isHidden,
      itinerary,
      comments,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
    };
  }

  /**
   * BLG-02 / BLG-09 / BLG-11: published posts, optionally filtered by tag
   * and searched by keyword. Search results are ordered by likes + comments.
   */
  list(query: ListPostsQueryDto): Promise<Page<PostSummaryView>> {
    return this.listPublic({
      match: query.tag ? { tags: query.tag } : {},
      q: query.q,
      sort: query.sort ?? (query.q ? PostSort.POPULAR : PostSort.NEWEST),
      page: query.page ?? 1,
    });
  }

  /** BLG-08: clicking a tag lists the published posts that have it. */
  listByTag(tag: string, page: number) {
    return this.listPublic({
      match: { tags: tag },
      sort: PostSort.NEWEST,
      page,
    });
  }

  /** BLG-03: my posts, drafts included, newest first. */
  async findMine(user: BlogUser, query: MyPostsQueryDto) {
    const filter: Record<string, unknown> = {
      authorId: new Types.ObjectId(user.userId),
    };
    if (query.status) {
      filter.status = query.status;
    }
    const page = query.page ?? 1;
    const [posts, total] = await Promise.all([
      this.postModel
        .find(filter)
        .select('-body')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean<PostSource[]>()
        .exec(),
      this.postModel.countDocuments(filter).exec(),
    ]);
    return toPage(posts.map(toMyPostSummary), page, total);
  }

  /**
   * BLG-13 (optional): attach one of YOUR itineraries to your post, or
   * detach it with null. Readers see it only while it is public.
   */
  async attachItinerary(
    user: BlogUser,
    postId: string,
    dto: AttachItineraryDto,
  ) {
    const post = await this.access.getOwnedOrThrow(user, postId);

    if (dto.itineraryId === null) {
      post.itineraryId = null;
    } else {
      const owned = await this.itineraryModel
        .exists({
          _id: new Types.ObjectId(dto.itineraryId),
          ownerId: new Types.ObjectId(user.userId),
        })
        .exec();
      if (!owned) {
        throw new NotFoundException('Itinerary not found');
      }
      post.itineraryId = new Types.ObjectId(dto.itineraryId);
    }

    await this.save(post);
    return this.findOne(postId, user, 1);
  }

  /**
   * The one query behind every public post list (BLG-02, BLG-08, BLG-09,
   * BLG-12). It always starts from "published, not hidden" and drops posts
   * whose author is deactivated (ACC-12), so no list can leak a draft.
   *
   * Author conditions (deactivated accounts, BLG-09 search by author name)
   * are turned into author-id lists first, so the post filter can use its
   * indexes and authors are looked up only for the 10 posts on the page.
   */
  async listPublic(options: PublicListOptions): Promise<Page<PostSummaryView>> {
    const pattern = options.q ? containsPattern(options.q) : null;
    const [deactivatedIds, namedAuthorIds] = await Promise.all([
      this.userModel.distinct('_id', { status: UserStatus.DEACTIVATED }).exec(),
      pattern
        ? this.userModel.distinct('_id', { name: pattern }).exec()
        : Promise.resolve([]),
    ]);

    const conditions: Record<string, unknown>[] = [
      options.match ?? {},
      { status: PostStatus.PUBLISHED, isHidden: false },
      { authorId: { $nin: deactivatedIds } },
    ];
    if (pattern) {
      conditions.push({
        $or: [
          { title: pattern },
          { tags: pattern },
          { authorId: { $in: namedAuthorIds } },
        ],
      });
    }

    const pipeline: PipelineStage[] = [
      { $match: { $and: conditions } },
      {
        $addFields: {
          interactionScore: { $add: ['$likeCount', '$commentCount'] },
        },
      },
      {
        $sort:
          options.sort === PostSort.POPULAR
            ? { interactionScore: -1, publishedAt: -1, _id: -1 }
            : options.sort === PostSort.OLDEST
              ? { publishedAt: 1, _id: 1 }
              : { publishedAt: -1, _id: -1 },
      },
      {
        $facet: {
          items: [
            { $skip: (options.page - 1) * PAGE_SIZE },
            { $limit: PAGE_SIZE },
            {
              $lookup: {
                from: this.userModel.collection.name,
                let: { authorId: '$authorId' },
                // Only the name and status ever leave the users collection.
                pipeline: [
                  { $match: { $expr: { $eq: ['$_id', '$$authorId'] } } },
                  { $project: { name: 1, status: 1 } },
                ],
                as: 'author',
              },
            },
            // Accounts are deactivated, never deleted; a missing one is
            // shown as "Deleted user" rather than shortening the page.
            { $unwind: { path: '$author', preserveNullAndEmptyArrays: true } },
            {
              $project: {
                title: 1,
                tags: 1,
                status: 1,
                publishedAt: 1,
                createdAt: 1,
                likeCount: 1,
                commentCount: 1,
                author: 1,
                // Enough text for the excerpt, not the whole body.
                body: { $substrCP: ['$body', 0, EXCERPT_LENGTH * 2] },
                images: { $slice: ['$images', 1] },
              },
            },
          ],
          total: [{ $count: 'count' }],
        },
      },
    ];

    const [result] = await this.postModel
      .aggregate<{ items: ListedPost[]; total: { count: number }[] }>(pipeline)
      .exec();
    const total = result?.total[0]?.count ?? 0;
    const items = (result?.items ?? []).map((post) =>
      toPostSummary(post, post.author),
    );
    return toPage(items, options.page, total);
  }

  /** BLG-13: the attached itinerary, if this viewer may see it. */
  private async attachedItinerary(
    itineraryId: Types.ObjectId | null,
    viewer: BlogUser | null,
  ) {
    if (!itineraryId) {
      return null;
    }
    const itinerary = await this.itineraryModel
      .findById(itineraryId)
      .lean<ItinerarySource>()
      .exec();
    if (!itinerary) {
      return null; // deleted since it was attached
    }
    const isPublic =
      itinerary.visibility === ItineraryVisibility.PUBLIC &&
      !itinerary.isHidden;
    const isOwnerOrAdmin =
      viewer !== null &&
      (viewer.userId === itinerary.ownerId.toString() ||
        viewer.role === UserRole.ADMIN);
    if (!isPublic && !isOwnerOrAdmin) {
      return null;
    }
    return toItinerarySummary(itinerary);
  }

  private async save(post: PostDocument): Promise<void> {
    try {
      await post.save();
    } catch (error) {
      rethrowVersionConflict(error);
    }
  }
}
