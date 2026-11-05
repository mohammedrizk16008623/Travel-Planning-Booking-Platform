import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { User } from '../users/schemas/user.schema';
import { BlogUser } from './auth/blog-auth.guard';
import {
  AuthorSource,
  canViewPost,
  isPubliclyVisible,
  PostSource,
} from './post-view';
import { Post, PostDocument } from './schemas/post.schema';

export interface PostWithAuthor {
  post: PostSource;
  author: AuthorSource | null;
}

/**
 * Loads posts and decides who may see or act on them. Every service in the
 * blog module goes through here, so the visibility rules live in one place.
 *
 * "Not allowed" and "does not exist" both give 404, so nobody can tell that a
 * draft or a hidden post exists.
 */
@Injectable()
export class PostAccessService {
  constructor(
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  async load(postId: string): Promise<PostWithAuthor | null> {
    const post = await this.postModel
      .findById(postId)
      .lean<PostSource>()
      .exec();
    if (!post) {
      return null;
    }
    const author = await this.userModel
      .findById(post.authorId)
      .select('name status')
      .lean<AuthorSource>()
      .exec();
    return { post, author: author ?? null };
  }

  /** BLG-02: the post if this viewer may see it, else 404. */
  async getViewableOrThrow(
    postId: string,
    viewer: BlogUser | null,
  ): Promise<PostWithAuthor> {
    const found = await this.load(postId);
    if (
      !found ||
      !canViewPost(found.post, found.author?.status ?? null, viewer)
    ) {
      throw new NotFoundException('Post not found');
    }
    return found;
  }

  /**
   * BLG-05 / BLG-06: comments and likes are only for published, visible
   * posts. The author of a draft gets a clear 400; anyone else gets 404.
   */
  async getInteractableOrThrow(
    postId: string,
    user: BlogUser,
  ): Promise<PostWithAuthor> {
    const found = await this.getViewableOrThrow(postId, user);
    if (!isPubliclyVisible(found.post, found.author?.status ?? null)) {
      throw new BadRequestException(
        'You can only comment on or like published posts',
      );
    }
    return found;
  }

  /** BLG-04 / BLG-10: the author's own post as a document, else 404. */
  async getOwnedOrThrow(user: BlogUser, postId: string): Promise<PostDocument> {
    const post = await this.postModel
      .findOne(this.ownedFilter(user, postId))
      .exec();
    if (!post) {
      throw new NotFoundException('Post not found');
    }
    return post;
  }

  ownedFilter(user: BlogUser, postId: string) {
    return {
      _id: new Types.ObjectId(postId),
      authorId: new Types.ObjectId(user.userId),
    };
  }

  /** Name and status of several users at once, by id. */
  async findAuthors(ids: Types.ObjectId[]): Promise<Map<string, AuthorSource>> {
    if (ids.length === 0) {
      return new Map();
    }
    const unique = [...new Set(ids.map((id) => id.toString()))].map(
      (id) => new Types.ObjectId(id),
    );
    const users = await this.userModel
      .find({ _id: { $in: unique } })
      .select('name status')
      .lean<AuthorSource[]>()
      .exec();
    return new Map(users.map((user) => [user._id.toString(), user]));
  }
}
