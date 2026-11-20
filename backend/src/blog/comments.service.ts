import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';

import { UserRole, UserStatus } from '../users/schemas/user.schema';
import { BlogUser } from './auth/blog-auth.guard';
import { BlogNotificationsService } from './blog-notifications.service';
import { PAGE_SIZE, Page, toPage } from './common/validation';
import { CommentDto } from './dto/comment.dto';
import { PostAccessService } from './post-access.service';
import { CommentSource, CommentView, toCommentView } from './post-view';
import { PostComment } from './schemas/post-comment.schema';
import { Post, PostStatus } from './schemas/post.schema';

/** BLG-05 / BLG-07: comments on published posts. */
@Injectable()
export class CommentsService {
  constructor(
    @InjectModel(PostComment.name)
    private readonly commentModel: Model<PostComment>,
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
    @InjectConnection() private readonly connection: Connection,
    private readonly access: PostAccessService,
    private readonly blogNotifications: BlogNotificationsService,
  ) {}

  /** BLG-05: comment on a published post; its author is notified. */
  async create(
    user: BlogUser,
    postId: string,
    dto: CommentDto,
  ): Promise<CommentView> {
    const { post } = await this.access.getInteractableOrThrow(postId, user);

    let created: CommentSource | undefined;
    await this.connection.transaction(async (session) => {
      // Counted only if the post is STILL published and visible, in the
      // same transaction, so a post unpublished or deleted a moment ago
      // cannot get a comment.
      const counted = await this.postModel
        .updateOne(
          {
            _id: new Types.ObjectId(postId),
            status: PostStatus.PUBLISHED,
            isHidden: false,
          },
          { $inc: { commentCount: 1 } },
          { session },
        )
        .exec();
      if (counted.matchedCount === 0) {
        throw new NotFoundException('Post not found');
      }
      const [comment] = await this.commentModel.create(
        [
          {
            postId: new Types.ObjectId(postId),
            authorId: new Types.ObjectId(user.userId),
            body: dto.body,
          },
        ],
        { session },
      );
      created = comment.toObject<CommentSource>();
    });

    await this.blogNotifications.commentAdded(post, created!._id, user);
    return toCommentView(created!, this.selfAsAuthor(user));
  }

  /**
   * BLG-07: edit one of your own comments. Not allowed once an admin has
   * hidden it (GEN-10), or while its post is not published and visible.
   */
  async update(
    user: BlogUser,
    commentId: string,
    dto: CommentDto,
  ): Promise<CommentView> {
    const existing = await this.commentModel
      .findOne(this.ownedFilter(user, commentId))
      .select('postId isHidden')
      .lean<Pick<CommentSource, 'postId' | 'isHidden'>>()
      .exec();
    if (!existing) {
      throw new NotFoundException('Comment not found');
    }
    if (existing.isHidden) {
      throw new ForbiddenException(
        'This comment was hidden by a moderator and can no longer be edited',
      );
    }
    await this.access.getInteractableOrThrow(existing.postId.toString(), user);

    const comment = await this.commentModel
      .findOneAndUpdate(
        // isHidden again: an admin may hide it between the two queries.
        { ...this.ownedFilter(user, commentId), isHidden: false },
        { $set: { body: dto.body } },
        { new: true, runValidators: true },
      )
      .lean<CommentSource>()
      .exec();
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }
    return toCommentView(comment, this.selfAsAuthor(user));
  }

  /** BLG-07: delete one of your own comments (hidden ones included). */
  async remove(user: BlogUser, commentId: string): Promise<void> {
    await this.deleteComment(this.ownedFilter(user, commentId));
  }

  /**
   * GEN-10 hook for the admin moderation flow: delete ANY comment, keeping
   * the post's commentCount right, exactly like the author's own delete.
   */
  async adminRemove(commentId: Types.ObjectId): Promise<void> {
    await this.deleteComment({ _id: commentId });
  }

  /**
   * GEN-09: true if the comment exists, is not hidden, and sits on a post
   * anyone may see.
   */
  async isPubliclyVisible(commentId: Types.ObjectId): Promise<boolean> {
    const comment = await this.commentModel
      .findOne({ _id: commentId, isHidden: false })
      .select('postId')
      .lean<{ postId: Types.ObjectId }>()
      .exec();
    if (!comment) return false;
    return (
      (await this.postModel
        .exists({
          _id: comment.postId,
          status: PostStatus.PUBLISHED,
          isHidden: false,
        })
        .exec()) !== null
    );
  }

  private async deleteComment(filter: Record<string, unknown>): Promise<void> {
    await this.connection.transaction(async (session) => {
      const deleted = await this.commentModel
        .findOneAndDelete(filter, { session })
        .lean<CommentSource>()
        .exec();
      if (!deleted) {
        throw new NotFoundException('Comment not found');
      }
      // commentCount only counts visible comments (see setHidden).
      if (!deleted.isHidden) {
        await this.changeCount(deleted.postId, -1, session);
      }
    });
  }

  /**
   * GEN-10 hook for the admin moderation flow: hide or unhide a comment.
   * The post's commentCount only counts visible comments, so this changes
   * the flag and the count together. Setting the current value is a no-op.
   * The comment's author is notified when the flag actually changes.
   */
  async setHidden(commentId: string, isHidden: boolean): Promise<void> {
    const moderated: { comment: CommentSource | null } = { comment: null };
    await this.connection.transaction(async (session) => {
      moderated.comment = null; // a retried transaction starts clean
      const changed = await this.commentModel
        .findOneAndUpdate(
          { _id: new Types.ObjectId(commentId), isHidden: !isHidden },
          { $set: { isHidden } },
          { session },
        )
        .lean<CommentSource>()
        .exec();
      if (changed) {
        await this.changeCount(changed.postId, isHidden ? -1 : 1, session);
        moderated.comment = changed;
        return;
      }
      const exists = await this.commentModel
        .exists({ _id: new Types.ObjectId(commentId) })
        .session(session)
        .exec();
      if (!exists) {
        throw new NotFoundException('Comment not found');
      }
    });

    if (moderated.comment) {
      await this.blogNotifications.commentModerated(
        moderated.comment,
        isHidden,
      );
    }
  }

  private async changeCount(
    postId: Types.ObjectId,
    delta: 1 | -1,
    session: ClientSession,
  ): Promise<void> {
    await this.postModel
      .updateOne(
        delta < 0 ? { _id: postId, commentCount: { $gt: 0 } } : { _id: postId },
        { $inc: { commentCount: delta } },
        { session },
      )
      .exec();
  }

  /**
   * BLG-02 / BLG-05: a post's comments, oldest first, 10 per page.
   * Hidden comments (GEN-10) are shown only to their author and admins.
   */
  async listForPost(
    postId: Types.ObjectId,
    viewer: BlogUser | null,
    page: number,
  ): Promise<Page<CommentView>> {
    const filter: Record<string, unknown> = { postId };
    if (viewer?.role !== UserRole.ADMIN) {
      filter.$or = viewer
        ? [{ isHidden: false }, { authorId: new Types.ObjectId(viewer.userId) }]
        : [{ isHidden: false }];
    }

    const [comments, total] = await Promise.all([
      this.commentModel
        .find(filter)
        .sort({ createdAt: 1, _id: 1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean<CommentSource[]>()
        .exec(),
      this.commentModel.countDocuments(filter).exec(),
    ]);

    const authors = await this.access.findAuthors(
      comments.map((comment) => comment.authorId),
    );
    return toPage(
      comments.map((comment) =>
        toCommentView(comment, authors.get(comment.authorId.toString())),
      ),
      page,
      total,
    );
  }

  private ownedFilter(user: BlogUser, commentId: string) {
    return {
      _id: new Types.ObjectId(commentId),
      authorId: new Types.ObjectId(user.userId),
    };
  }

  async getForModeration(id: Types.ObjectId) {
    const comment = await this.commentModel
      .findById(id)
      .lean<CommentSource>()
      .exec();
    if (!comment) throw new NotFoundException('Comment not found');
    const authors = await this.access.findAuthors([comment.authorId]);
    return {
      ...toCommentView(comment, authors.get(comment.authorId.toString())),
      postId: comment.postId.toString(),
    };
  }

  /** The logged-in user is active by definition (checked by the guard). */
  private selfAsAuthor(user: BlogUser) {
    return {
      _id: new Types.ObjectId(user.userId),
      name: user.name,
      status: UserStatus.ACTIVE,
    };
  }
}
