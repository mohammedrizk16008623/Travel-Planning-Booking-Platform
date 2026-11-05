import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';

import { BlogUser } from './auth/blog-auth.guard';
import { isDuplicateKeyError } from './common/validation';
import { PostAccessService } from './post-access.service';
import { PostLike } from './schemas/post-like.schema';
import { Post, PostStatus } from './schemas/post.schema';

export interface LikeResult {
  postId: string;
  liked: boolean;
  likeCount: number;
}

/** BLG-06: like a post at most once, remove the like, show the count. */
@Injectable()
export class LikesService {
  constructor(
    @InjectModel(PostLike.name) private readonly likeModel: Model<PostLike>,
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
    @InjectConnection() private readonly connection: Connection,
    private readonly access: PostAccessService,
  ) {}

  async like(user: BlogUser, postId: string): Promise<LikeResult> {
    await this.access.getInteractableOrThrow(postId, user);

    try {
      await this.connection.transaction(async (session) => {
        // The unique (postId, userId) index makes a second like fail here,
        // even when two requests arrive at the same moment.
        await this.likeModel.create(
          [
            {
              postId: new Types.ObjectId(postId),
              userId: new Types.ObjectId(user.userId),
            },
          ],
          { session },
        );
        const counted = await this.postModel
          .updateOne(
            {
              _id: new Types.ObjectId(postId),
              status: PostStatus.PUBLISHED,
              isHidden: false,
            },
            { $inc: { likeCount: 1 } },
            { session },
          )
          .exec();
        if (counted.matchedCount === 0) {
          throw new NotFoundException('Post not found');
        }
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('You already liked this post');
      }
      throw error;
    }

    return this.result(postId, true);
  }

  async unlike(user: BlogUser, postId: string): Promise<LikeResult> {
    const exists = await this.postModel
      .exists({ _id: new Types.ObjectId(postId) })
      .exec();
    if (!exists) {
      throw new NotFoundException('Post not found');
    }

    await this.connection.transaction(async (session) => {
      const removed = await this.likeModel
        .deleteOne(
          {
            postId: new Types.ObjectId(postId),
            userId: new Types.ObjectId(user.userId),
          },
          { session },
        )
        .exec();
      if (removed.deletedCount === 0) {
        throw new NotFoundException('You have not liked this post');
      }
      await this.postModel
        .updateOne(
          { _id: new Types.ObjectId(postId), likeCount: { $gt: 0 } },
          { $inc: { likeCount: -1 } },
          { session },
        )
        .exec();
    });

    return this.result(postId, false);
  }

  /** Lets the post page show a filled or empty like button. */
  async isLikedBy(postId: Types.ObjectId, viewer: BlogUser | null) {
    if (!viewer) {
      return false;
    }
    const like = await this.likeModel
      .exists({ postId, userId: new Types.ObjectId(viewer.userId) })
      .exec();
    return like !== null;
  }

  private async result(postId: string, liked: boolean): Promise<LikeResult> {
    const post = await this.postModel
      .findById(postId)
      .select('likeCount')
      .lean<{ likeCount: number }>()
      .exec();
    return { postId, liked, likeCount: post?.likeCount ?? 0 };
  }
}
