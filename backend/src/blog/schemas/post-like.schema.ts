import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PostLikeDocument = HydratedDocument<PostLike>;

/** BLG-06: one document per (post, user) pair. */
@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class PostLike {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Post', required: true })
  postId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  createdAt!: Date;
}

export const PostLikeSchema = SchemaFactory.createForClass(PostLike);

// BLG-06 "like a post once": the database itself rejects a second like, so
// two simultaneous requests cannot both succeed.
PostLikeSchema.index({ postId: 1, userId: 1 }, { unique: true });
