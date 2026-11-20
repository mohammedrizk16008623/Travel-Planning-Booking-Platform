import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type ReviewDocument = HydratedDocument<Review>;

/** HTL-23: one rating (1-5) + optional text per Completed reservation. */
@Schema({ timestamps: true })
export class Review {
  // One review per reservation, regardless of the number of rooms.
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'HotelBooking',
    required: true,
    unique: true,
  })
  bookingId!: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Hotel',
    required: true,
    index: true,
  })
  hotelId!: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId!: Types.ObjectId;

  @Prop({ required: true, min: 1, max: 5 })
  rating!: number;

  @Prop({ type: String, maxlength: 1000, trim: true })
  comment?: string;

  // GEN-10 (moderation, owned by another member): hidden reviews are left out
  // of the public list and of the hotel's average rating.
  @Prop({ type: Boolean, default: false })
  isHidden!: boolean;


  /**
   * HTL-26: Reply written by the hotel's assigned moderator.
   * Undefined means no reply exists.
   */
  @Prop({
    type: String,
    trim: true,
    maxlength: 1000,
    default: undefined,
  })
  moderatorReply?: string;

  /** Timestamp of the moderator reply. */
  @Prop({
    type: Date,
    default: undefined,
  })
  moderatorRepliedAt?: Date;

  /** Moderator who originally wrote the reply. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    default: undefined,
  })
  moderatorReplyBy?: Types.ObjectId;


  // Automatically managed by Mongoose timestamps.
  createdAt!: Date;
  updatedAt!: Date;
}

export const ReviewSchema = SchemaFactory.createForClass(Review);

// Newest-first public list per hotel (HTL-24).
ReviewSchema.index({ hotelId: 1, isHidden: 1, createdAt: -1 });