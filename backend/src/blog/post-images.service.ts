import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { User } from '../users/schemas/user.schema';
import { detectImageType } from '../itineraries/storage/image-signature';
import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import { BlogUser } from './auth/blog-auth.guard';
import { PostAccessService } from './post-access.service';
import { canViewPost, ImageView, toImageView } from './post-view';
import { MAX_POST_IMAGES, Post, PostImage } from './schemas/post.schema';
import {
  isStoredImageName,
  PostImageStorageService,
} from './storage/post-image-storage.service';

export interface PostImagesResult {
  postId: string;
  images: ImageView[];
}

/**
 * BLG-10 / GEN-08: attach images to your own post and remove them.
 * JPG or PNG only (checked from the file's bytes), max 5 MB each (enforced by
 * the upload interceptor), max 5 per post.
 */
@Injectable()
export class PostImagesService {
  private readonly logger = new Logger(PostImagesService.name);

  constructor(
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly access: PostAccessService,
    private readonly storage: PostImageStorageService,
  ) {}

  async addImage(
    user: BlogUser,
    postId: string,
    file: UploadedImageFile | undefined,
  ): Promise<PostImagesResult> {
    if (!file) {
      throw new BadRequestException(
        "An image file is required in the form field 'image'",
      );
    }
    if (file.size === 0) {
      throw new BadRequestException('The image file is empty');
    }
    // Decide the type from the file's bytes, not its name or Content-Type.
    const mimeType = detectImageType(file.buffer);
    if (!mimeType) {
      throw new BadRequestException('Only JPG and PNG images are allowed');
    }

    // Cheap early check so a full post does not cost a disk write.
    const current = await this.access.getOwnedOrThrow(user, postId);
    if (current.images.length >= MAX_POST_IMAGES) {
      throw this.tooManyImages();
    }

    const fileName = await this.storage.save(file.buffer, mimeType);

    // The real limit check, done by the database in ONE step: "push only if
    // there is no 5th image yet". Two uploads at 4 images cannot both pass.
    let pushed: { matchedCount: number };
    try {
      pushed = await this.postModel
        .updateOne(
          {
            ...this.access.ownedFilter(user, postId),
            [`images.${MAX_POST_IMAGES - 1}`]: { $exists: false },
          },
          { $push: { images: { fileName, mimeType, size: file.size } } },
        )
        .exec();
    } catch (error) {
      // The write failed, or MAY have succeeded with the reply lost.
      if (await this.isImageAttached(user, postId, fileName)) {
        return this.imagesOf(user, postId);
      }
      throw error;
    }

    if (pushed.matchedCount === 0) {
      await this.storage.remove([fileName]);
      const stillExists = await this.postModel
        .exists(this.access.ownedFilter(user, postId))
        .exec();
      throw stillExists
        ? this.tooManyImages()
        : new NotFoundException('Post not found');
    }

    return this.imagesOf(user, postId);
  }

  async removeImage(
    user: BlogUser,
    postId: string,
    imageId: string,
  ): Promise<PostImagesResult> {
    const post = await this.access.getOwnedOrThrow(user, postId);
    const image = post.images.id(imageId);
    if (!image) {
      throw new NotFoundException('Image not found on this post');
    }

    await this.postModel
      .updateOne(this.access.ownedFilter(user, postId), {
        $pull: { images: { _id: image._id } },
      })
      .exec();
    await this.storage.remove([image.fileName]);

    return this.imagesOf(user, postId);
  }

  /**
   * GEN-08 "served by URL": an image follows its post's CURRENT visibility,
   * checked on every request, so unpublishing a post or an admin hiding it
   * takes effect immediately. `getViewer` is only called for non-public
   * posts, so public images never cost a login lookup.
   */
  async canView(
    fileName: string,
    getViewer: () => Promise<BlogUser | null>,
  ): Promise<boolean> {
    if (!isStoredImageName(fileName)) {
      return false; // never a real image: no database lookup needed
    }
    const post = await this.postModel
      .findOne({ 'images.fileName': fileName })
      .select('authorId status isHidden')
      .lean<Pick<Post, 'authorId' | 'status' | 'isHidden'>>()
      .exec();
    if (!post) {
      return false; // not attached to any post: never served
    }
    const author = await this.userModel
      .findById(post.authorId)
      .select('status')
      .lean<Pick<User, 'status'>>()
      .exec();
    const authorStatus = author?.status ?? null;

    if (canViewPost(post, authorStatus, null)) {
      return true;
    }
    return canViewPost(post, authorStatus, await getViewer());
  }

  private async imagesOf(
    user: BlogUser,
    postId: string,
  ): Promise<PostImagesResult> {
    const post = await this.access.getOwnedOrThrow(user, postId);
    return {
      postId,
      images: post.images.map((image: PostImage) => toImageView(image)),
    };
  }

  /**
   * After a failed image write: was the file attached anyway? If not, delete
   * the new file so it does not become an orphan. If that cannot be checked,
   * keep it (a leftover costs disk space; deleting a real image breaks it).
   */
  private async isImageAttached(
    user: BlogUser,
    postId: string,
    fileName: string,
  ): Promise<boolean> {
    let attached: unknown;
    try {
      attached = await this.postModel
        .exists({
          ...this.access.ownedFilter(user, postId),
          'images.fileName': fileName,
        })
        .exec();
    } catch {
      this.logger.warn(
        `Image upload failed and could not be verified; kept file ${fileName} for manual cleanup`,
      );
      return false;
    }
    if (!attached) {
      await this.storage.remove([fileName]);
      return false;
    }
    return true;
  }

  private tooManyImages() {
    return new ConflictException(
      `A post can have at most ${MAX_POST_IMAGES} images`,
    );
  }
}
