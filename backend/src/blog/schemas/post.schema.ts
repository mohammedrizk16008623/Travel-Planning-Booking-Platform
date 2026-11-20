import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PostDocument = HydratedDocument<Post>;

/** BLG-01: a post is saved as Draft or Published. */
export enum PostStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
}

/** Limits from the requirements sheet. */
export const MAX_POST_TAGS = 5; // BLG-08
export const MAX_TAG_LENGTH = 30; // BLG-08
export const MAX_POST_IMAGES = 5; // GEN-08
/** Not fixed by the sheet; generous limits that still block abuse. */
export const MAX_TITLE_LENGTH = 150;
export const MAX_BODY_LENGTH = 20000;

/** BLG-10 / GEN-08: an uploaded image stored on the server. */
@Schema({ _id: true })
export class PostImage {
  _id!: Types.ObjectId;

  /** Random server-generated file name; never the uploader's file name. */
  @Prop({ required: true })
  fileName!: string;

  @Prop({ required: true, enum: ['image/jpeg', 'image/png'] })
  mimeType!: string;

  @Prop({ required: true })
  size!: number;

  @Prop({ type: Date, default: () => new Date() })
  uploadedAt!: Date;
}

export const PostImageSchema = SchemaFactory.createForClass(PostImage);

/**
 * BLG-01: a blog post.
 *
 * Comments and likes are kept in their own collections (they can grow
 * without limit), while `likeCount` and `commentCount` are stored on the post
 * and changed in the same transaction as the like/comment. That keeps the
 * BLG-09 ordering (likes + comments) cheap to sort on.
 */
@Schema({
  timestamps: true,
  // Two simultaneous edits of the same post fail with a VersionError (409)
  // instead of silently overwriting each other.
  optimisticConcurrency: true,
})
export class Post {
  /** The author always comes from the logged-in user, never from the body. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  authorId!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: MAX_TITLE_LENGTH })
  title!: string;

  @Prop({ required: true, trim: true, maxlength: MAX_BODY_LENGTH })
  body!: string;

  /** BLG-08: up to 5 tags, stored lower-case so tag search is exact. */
  @Prop({ type: [String], default: [] })
  tags!: string[];

  @Prop({
    type: String,
    enum: PostStatus,
    default: PostStatus.DRAFT,
  })
  status!: PostStatus;

  /** Set the first time the post is published; the "date" shown publicly. */
  @Prop({ type: Date, default: null })
  publishedAt!: Date | null;

  @Prop({ type: [PostImageSchema], default: [] })
  images!: Types.DocumentArray<PostImage>;

  @Prop({ default: 0, min: 0 })
  likeCount!: number;

  @Prop({ default: 0, min: 0 })
  commentCount!: number;

  /**
   * GEN-10 hook: set by the admin moderation flow (not part of this module).
   * Hidden posts are visible only to their author and admins.
   */
  @Prop({ default: false })
  isHidden!: boolean;

  /** BLG-13 (optional): an itinerary attached by the author. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Itinerary', default: null })
  itineraryId!: Types.ObjectId | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const PostSchema = SchemaFactory.createForClass(Post);

// BLG-02 / BLG-09: public listing (newest first).
PostSchema.index({ status: 1, isHidden: 1, publishedAt: -1 });
// BLG-08: posts with a tag.
PostSchema.index({ tags: 1, status: 1 });
// BLG-03 / BLG-12: an author's posts.
PostSchema.index({ authorId: 1, createdAt: -1 });
// GEN-08: finding which post an image belongs to, on every image request.
PostSchema.index({ 'images.fileName': 1 });
