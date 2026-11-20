import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type NotificationDocument = HydratedDocument<Notification>;

export const MAX_NOTIFICATION_TYPE_LENGTH = 60;
export const MAX_NOTIFICATION_TITLE_LENGTH = 150;
export const MAX_NOTIFICATION_MESSAGE_LENGTH = 1000;

/**
 * An in-app notification (project description, section 6.7).
 *
 * Shared by every module: the blog, bookings, payments and admin features
 * each create their own notifications through NotificationsService.notify.
 */
@Schema({ timestamps: true })
export class Notification {
  /** The user who receives the notification. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  /** What happened, e.g. "blog_comment" or "hotel_booking_confirmed". */
  @Prop({
    required: true,
    trim: true,
    maxlength: MAX_NOTIFICATION_TYPE_LENGTH,
  })
  type!: string;

  @Prop({
    required: true,
    trim: true,
    maxlength: MAX_NOTIFICATION_TITLE_LENGTH,
  })
  title!: string;

  @Prop({
    required: true,
    trim: true,
    maxlength: MAX_NOTIFICATION_MESSAGE_LENGTH,
  })
  message!: string;

  /** Ids the frontend needs to link to the item, e.g. { postId }. */
  @Prop({ type: Object, default: {} })
  data!: Record<string, unknown>;

  /**
   * Optional: at most one notification per (user, key). Used so that, for
   * example, liking, unliking and liking a post again does not notify its
   * author twice. Never returned to the client.
   */
  @Prop({ type: String, select: false })
  dedupeKey?: string;

  /** null while unread. */
  @Prop({ type: Date, default: null })
  readAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);

// The inbox: newest first, and the unread count.
NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, readAt: 1 });
// One notification per (user, dedupeKey); notifications without a key are
// not limited.
NotificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
  },
);
