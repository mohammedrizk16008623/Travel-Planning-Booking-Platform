import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PostCommentDocument = HydratedDocument<PostComment>;

/** BLG-05: a comment is non-empty and at most 500 characters. */
export const MAX_COMMENT_LENGTH = 500;

/** BLG-05 / BLG-07: a comment on a published post. */
@Schema({ timestamps: true })
export class PostComment {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Post', required: true })
  postId!: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  authorId!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: MAX_COMMENT_LENGTH })
  body!: string;

  /**
   * GEN-10 hook: set by the admin moderation flow (not part of this module)
   * through CommentsService.setHidden, which also keeps the post's
   * commentCount (visible comments only) in step. Hidden comments are
   * visible only to their author and admins, and can no longer be edited.
   */
  @Prop({ default: false })
  isHidden!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const PostCommentSchema = SchemaFactory.createForClass(PostComment);

// BLG-05: a post's comments in chronological order.
PostCommentSchema.index({ postId: 1, createdAt: 1 });
