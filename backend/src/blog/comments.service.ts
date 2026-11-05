import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';

import { UserRole, UserStatus } from '../users/schemas/user.schema';
import { BlogUser } from './auth/blog-auth.guard';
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
  ) {}

  /** BLG-05: comment on a published post. */
  async create(
    user: BlogUser,
    postId: string,
    dto: CommentDto,
  ): Promise<CommentView> {
    await this.access.getInteractableOrThrow(postId, user);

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

    return toCommentView(created!, this.selfAsAuthor(user));
  }

  /** BLG-07: edit one of your own comments. */
  async update(
    user: BlogUser,
    commentId: string,
    dto: CommentDto,
  ): Promise<CommentView> {
    const comment = await this.commentModel
      .findOneAndUpdate(
        this.ownedFilter(user, commentId),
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

  /** BLG-07: delete one of your own comments. */
  async remove(user: BlogUser, commentId: string): Promise<void> {
    await this.connection.transaction(async (session) => {
      const deleted = await this.commentModel
        .findOneAndDelete(this.ownedFilter(user, commentId), { session })
        .lean<CommentSource>()
        .exec();
      if (!deleted) {
        throw new NotFoundException('Comment not found');
      }
      await this.postModel
        .updateOne(
          { _id: deleted.postId, commentCount: { $gt: 0 } },
          { $inc: { commentCount: -1 } },
          { session },
        )
        .exec();
    });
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

  /** The logged-in user is active by definition (checked by the guard). */
  private selfAsAuthor(user: BlogUser) {
    return {
      _id: new Types.ObjectId(user.userId),
      name: user.name,
      status: UserStatus.ACTIVE,
    };
  }
}
